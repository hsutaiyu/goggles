if (!window.GogglesSelectorGenerator || !window.GogglesSourceMaps) {
  console.error('[Goggles] Required libraries not loaded; aborting content script.', {
    selectorGenerator: !!window.GogglesSelectorGenerator,
    sourceMaps: !!window.GogglesSourceMaps,
  });
  throw new Error('Goggles libraries missing');
}

const { generateSelector, generateXPath, generateDomPath } = window.GogglesSelectorGenerator;
const { getSourceMapForElement } = window.GogglesSourceMaps;

if (window.__gogglesContentScriptLoaded) {
  console.log('[Goggles] Content script already loaded on', window.location.href);
} else {
  window.__gogglesContentScriptLoaded = true;
  console.log('[Goggles] Content script loaded on', window.location.href, 'top frame:', window.self === window.top);
}

const IS_TOP_FRAME = window.self === window.top;
let overlay = null;
let highlightBox = null;
let tagBubble = null;
let activeCommentCard = null;
let pins = new Map();
let _annotationMode = false;
let panel = null;
let panelRoot = null;
let fab = null;
let responseSessionId = null;
let healthCheckInterval = null;

const COMPUTED_STYLE_WHITELIST = new Set([
  'color',
  'background-color',
  'background-image',
  'font-size',
  'font-weight',
  'font-family',
  'line-height',
  'text-align',
  'padding',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'margin',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'border',
  'border-radius',
  'width',
  'height',
  'display',
  'position',
  'top',
  'right',
  'bottom',
  'left',
  'flex-direction',
  'justify-content',
  'align-items',
  'gap',
  'box-shadow',
]);

const PANEL_HTML = `
  <div id="goggles-panel">
    <header>
      <div class="logo" style="background-image: url('${browser.runtime.getURL('icons/goggles.png')}')"></div>
      <div class="brand"><h1>GOGGLES</h1></div>
      <span id="goggles-status" class="status disconnected">napping</span>
      <button id="goggles-close-panel" class="close-button" title="Close">×</button>
    </header>
    <button id="goggles-toggle-mode" class="mode-toggle">start tagging</button>
    <section class="settings">
      <div class="token-row">
        <input id="goggles-token" type="password" placeholder="paste token here" />
        <button id="goggles-save-token" title="save">→</button>
      </div>
      <div id="goggles-token-feedback" class="token-feedback"></div>
      <div class="workdir-row">
        <input id="goggles-workdir" type="text" placeholder="project directory" />
        <button id="goggles-pick-workdir" title="Pick folder">⋯</button>
      </div>
      <div id="goggles-workdir-feedback" class="token-feedback"></div>
      <button id="goggles-clear-session" class="clear-session-button" title="Delete local screenshots">clean up screenshots</button>
    </section>
    <section class="pins">
      <div class="pins-header">
        <h2>dropped pins</h2>
        <span id="goggles-pin-count" class="pin-count">0</span>
      </div>
      <ul id="goggles-pin-list">
        <li class="empty">nothing pinned yet — click something!</li>
      </ul>
    </section>
    <section class="response">
      <div class="response-header">
        <h2>agent</h2>
        <span id="goggles-response-status" class="response-status idle">waiting</span>
      </div>
      <div id="goggles-response-window" class="response-window">
        <div class="response-empty">your AI buddy's responses will show up here.</div>
      </div>
    </section>
    <footer>
      <button id="goggles-send" class="send-button">send</button>
      <p class="privacy">screenshots stay on your computer, but avoid sensitive pages, 'kay?</p>
    </footer>
  </div>
`;

const PANEL_CSS = `
  :host {
    all: initial;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, 'Cascadia Mono', monospace;
    font-size: 12px;
    line-height: 1.4;
    color: #e6edf3;
  }
  #goggles-panel {
    position: fixed;
    top: 0;
    right: 0;
    width: 320px;
    height: 64vh;
    min-height: 340px;
    max-height: 85vh;
    background: linear-gradient(180deg, #0b0d10 0%, #090a0c 100%);
    border: 1px solid rgba(0, 212, 255, 0.18);
    border-radius: 12px;
    box-shadow: 0 12px 40px rgba(0,0,0,0.6), 0 0 0 1px rgba(255,255,255,0.03);
    z-index: 2147483646;
    display: flex;
    flex-direction: column;
    padding: 12px;
    box-sizing: border-box;
    overflow-y: auto;
  }

  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 14px;
  }
  .logo {
    width: 28px;
    height: 28px;
    border-radius: 7px;
    background-size: cover;
    background-position: center;
    box-shadow: 0 0 12px rgba(0, 212, 255, 0.25);
  }
  .close-button {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    background: transparent;
    border: 1px solid rgba(255,255,255,0.12);
    border-radius: 6px;
    color: #8b949e;
    cursor: pointer;
    font-size: 15px;
    line-height: 1;
    padding: 0;
    margin-left: 6px;
  }
  .close-button:hover { color: #f0f6fc; border-color: rgba(255,255,255,0.25); }
  .brand { display: flex; flex-direction: column; gap: 1px; flex: 1; }
  .brand h1 {
    font-size: 13px;
    font-weight: 700;
    letter-spacing: 0.08em;
    margin: 0;
    color: #f0f6fc;
  }
  .status {
    display: inline-block;
    border-radius: 999px;
    font-size: 9px;
    font-weight: 700;
    padding: 2px 6px;
    text-transform: uppercase;
    white-space: nowrap;
  }
  .status.connected { background: rgba(0, 212, 255, 0.14); color: #00d4ff; box-shadow: 0 0 8px rgba(0, 212, 255, 0.15); }
  .status.disconnected { background: rgba(255, 82, 82, 0.12); color: #ff5252; }
  .mode-toggle {
    background: transparent;
    border: 1px solid rgba(0, 212, 255, 0.45);
    border-radius: 8px;
    color: #00d4ff;
    cursor: pointer;
    font-family: inherit;
    font-size: 12px;
    font-weight: 600;
    padding: 9px 10px;
    text-align: center;
    transition: all 0.15s ease;
    margin-bottom: 12px;
  }
  .mode-toggle:hover { background: rgba(0, 212, 255, 0.08); border-color: rgba(0, 212, 255, 0.7); }
  .mode-toggle.active { background: rgba(0, 212, 255, 0.14); color: #00d4ff; border-color: #00d4ff; box-shadow: 0 0 12px rgba(0, 212, 255, 0.2); }
  .settings { margin-bottom: 14px; }
  .token-row { display: flex; gap: 6px; }
  .token-row input {
    background: rgba(255,255,255,0.04);
    border: 1px solid rgba(255,255,255,0.12);
    border-radius: 6px;
    color: #e6edf3;
    flex: 1;
    font-family: inherit;
    font-size: 11px;
    padding: 7px 8px;
  }
  .token-row input:focus { outline: none; border-color: rgba(0, 212, 255, 0.6); }
  .token-row button {
    background: rgba(0, 212, 255, 0.1);
    border: 1px solid rgba(0, 212, 255, 0.35);
    border-radius: 6px;
    color: #00d4ff;
    cursor: pointer;
    font-family: inherit;
    font-size: 13px;
    font-weight: 700;
    padding: 0 9px;
  }
  .token-row button:hover { background: rgba(0, 212, 255, 0.18); }
  .workdir-row { display: flex; gap: 6px; margin-top: 8px; }
  .workdir-row input {
    background: rgba(255,255,255,0.04);
    border: 1px solid rgba(255,255,255,0.12);
    border-radius: 6px;
    color: #e6edf3;
    flex: 1;
    font-family: inherit;
    font-size: 11px;
    padding: 7px 8px;
  }
  .workdir-row input:focus { outline: none; border-color: rgba(0, 212, 255, 0.6); }
  .workdir-row button {
    background: rgba(0, 212, 255, 0.1);
    border: 1px solid rgba(0, 212, 255, 0.35);
    border-radius: 6px;
    color: #00d4ff;
    cursor: pointer;
    font-family: inherit;
    font-size: 16px;
    font-weight: 700;
    padding: 0 9px;
  }
  .workdir-row button:hover { background: rgba(0, 212, 255, 0.18); }
  .token-feedback {
    font-size: 10px;
    margin-top: 5px;
    min-height: 14px;
  }
  .token-feedback.success { color: #3cf0a8; }
  .token-feedback.error { color: #ff6b6b; }
  .clear-session-button {
    margin-top: 8px;
    width: 100%;
    padding: 6px 8px;
    font-size: 11px;
    color: #8b949e;
    background: transparent;
    border: 1px solid #30363d;
    border-radius: 6px;
    cursor: pointer;
    transition: all 0.15s ease;
  }
  .clear-session-button:hover { color: #ff6b6b; border-color: #ff6b6b; }
  .pins { flex: 1 1 35%; display: flex; flex-direction: column; min-height: 0; }
  .pins-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 8px;
  }
  .pins-header h2 {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.08em;
    margin: 0;
    text-transform: uppercase;
    color: #8b949e;
  }
  .pin-count {
    background: rgba(0, 212, 255, 0.12);
    border-radius: 999px;
    color: #00d4ff;
    font-size: 10px;
    font-weight: 700;
    min-width: 18px;
    padding: 1px 6px;
    text-align: center;
  }
  #goggles-pin-list {
    list-style: none;
    margin: 0;
    padding: 0;
    overflow-y: auto;
  }
  .pin-item {
    border-bottom: 1px solid rgba(255,255,255,0.06);
    padding: 8px 2px;
  }
  .pin-header {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-bottom: 4px;
  }
  .pin-number {
    background: rgba(0, 212, 255, 0.15);
    border-radius: 4px;
    color: #00d4ff;
    font-size: 10px;
    font-weight: 700;
    min-width: 18px;
    padding: 1px 5px;
    text-align: center;
  }
  .pin-tag {
    color: #8b949e;
    font-size: 10px;
    font-weight: 600;
    text-transform: uppercase;
  }
  .pin-comment {
    color: #c9d1d9;
    font-size: 11px;
    line-height: 1.35;
    margin-bottom: 3px;
  }
  .pin-selector code {
    color: #6e7681;
    font-size: 10px;
    word-break: break-all;
  }
  .empty {
    color: #6e7681;
    font-size: 11px;
    font-style: italic;
    padding: 10px 0;
    text-align: center;
  }
  .response {
    margin-top: 14px;
    border-top: 1px solid rgba(255,255,255,0.08);
    padding-top: 12px;
    flex: 1 1 65%;
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  .response-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 8px;
  }
  .response-header h2 {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.08em;
    margin: 0;
    text-transform: uppercase;
    color: #8b949e;
  }
  .response-status {
    border-radius: 999px;
    font-size: 9px;
    font-weight: 700;
    padding: 2px 6px;
    text-transform: uppercase;
  }
  .response-status.idle { background: rgba(255,255,255,0.08); color: #8b949e; }
  .response-status.loading {
    background: rgba(0, 212, 255, 0.14);
    color: #00d4ff;
    box-shadow: 0 0 8px rgba(0, 212, 255, 0.15);
  }
  .response-status.ready { background: rgba(60, 240, 168, 0.14); color: #3cf0a8; }
  .response-status.error { background: rgba(255, 82, 82, 0.14); color: #ff5252; }
  .response-window {
    background: rgba(0,0,0,0.25);
    border: 1px solid rgba(255,255,255,0.08);
    border-radius: 8px;
    padding: 10px;
    flex: 1;
    min-height: 60px;
    overflow-y: auto;
    font-family: ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    font-size: 12px;
    line-height: 1.5;
    color: #c9d1d9;
  }
  .response-empty {
    color: #6e7681;
    font-size: 11px;
    font-style: italic;
    text-align: center;
    padding: 16px 0;
  }
  .response-loading {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    padding: 20px 0;
    color: #8b949e;
    font-size: 11px;
  }
  .response-spinner {
    width: 16px;
    height: 16px;
    border: 2px solid rgba(0, 212, 255, 0.2);
    border-top-color: #00d4ff;
    border-radius: 50%;
    animation: goggles-spin 0.8s linear infinite;
  }
  @keyframes goggles-spin {
    to { transform: rotate(360deg); }
  }
  .response-window h1,
  .response-window h2,
  .response-window h3,
  .response-window h4 {
    color: #f0f6fc;
    margin: 16px 0 8px;
    font-weight: 600;
    line-height: 1.3;
  }
  .response-window h1 { font-size: 16px; border-bottom: 1px solid rgba(255,255,255,0.1); padding-bottom: 6px; }
  .response-window h2 { font-size: 14px; }
  .response-window h3 { font-size: 13px; }
  .response-window h4 { font-size: 12px; }
  .response-window p { margin: 0 0 10px; }
  .response-window p:last-child { margin-bottom: 0; }
  .response-window ul, .response-window ol { margin: 0 0 10px 18px; padding: 0; }
  .response-window li { margin-bottom: 4px; }
  .response-window code {
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    background: rgba(255,255,255,0.08);
    border-radius: 4px;
    padding: 2px 4px;
    font-size: 11px;
    color: #ff7b72;
  }
  .response-window pre {
    background: rgba(0,0,0,0.4);
    border: 1px solid rgba(255,255,255,0.08);
    border-radius: 6px;
    padding: 10px;
    overflow-x: auto;
    margin: 0 0 12px;
  }
  .response-window pre code {
    background: transparent;
    padding: 0;
    color: #e6edf3;
    font-size: 11px;
  }
  .response-window blockquote {
    border-left: 3px solid rgba(0, 212, 255, 0.5);
    margin: 0 0 10px;
    padding: 4px 12px;
    color: #8b949e;
    background: rgba(255,255,255,0.03);
    border-radius: 0 6px 6px 0;
  }
  .response-window hr {
    border: none;
    border-top: 1px solid rgba(255,255,255,0.1);
    margin: 12px 0;
  }
  .response-window a { color: #00d4ff; text-decoration: none; }
  .response-window a:hover { text-decoration: underline; }
  .response-window table {
    border-collapse: collapse;
    margin: 0 0 10px;
    width: 100%;
  }
  .response-window th,
  .response-window td {
    border: 1px solid rgba(255,255,255,0.1);
    padding: 5px 8px;
    text-align: left;
  }
  .response-window th { background: rgba(255,255,255,0.06); color: #f0f6fc; }
  footer {
    margin-top: 12px;
    padding-top: 12px;
    border-top: 1px solid rgba(255,255,255,0.08);
  }
  .send-button {
    background: linear-gradient(90deg, #00d4ff, #00a8ff);
    border: none;
    border-radius: 8px;
    color: #000;
    cursor: pointer;
    font-family: inherit;
    font-size: 12px;
    font-weight: 700;
    padding: 10px;
    width: 100%;
    box-shadow: 0 0 14px rgba(0, 212, 255, 0.25);
    transition: transform 0.1s ease;
  }
  .send-button:hover { transform: translateY(-1px); }
  .send-button:disabled { opacity: 0.55; cursor: not-allowed; transform: none; }
  .privacy {
    color: #484f58;
    font-size: 9px;
    margin: 8px 0 0;
    text-align: center;
  }
`;

function createPanel() {
  if (!IS_TOP_FRAME) return null;
  if (panel) return panel;

  const existingHost = document.getElementById('goggles-panel-host');
  if (existingHost) {
    existingHost.remove();
  }

  const host = document.createElement('div');
  host.id = 'goggles-panel-host';
  host.style.position = 'fixed';
  host.style.top = '0';
  host.style.right = '0';
  host.style.zIndex = '2147483646';
  document.body.appendChild(host);

  panelRoot = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = PANEL_CSS;
  panelRoot.appendChild(style);
  panelRoot.innerHTML += PANEL_HTML;
  panel = host;

  bindPanelEvents();
  loadPanelSettings();
  checkServerHealth();
  if (healthCheckInterval) {
    clearInterval(healthCheckInterval);
  }
  healthCheckInterval = setInterval(checkServerHealth, 5000);

  return panel;
}

function showPanel() {
  const el = createPanel();
  if (el) el.style.display = 'block';
  if (!fab) createFab();
  if (fab) fab.style.display = 'block';
  positionPanel();
  saveUiState({ panelVisible: true });
}

function hidePanel() {
  if (panel) panel.style.display = 'none';
  saveUiState({ panelVisible: false });
}

function closePanel() {
  requestDeactivateGoggles();
}

function positionPanel() {
  if (!panel || !panelRoot || !fab) return;
  const fabRect = fab.getBoundingClientRect();
  const panelEl = panelRoot.getElementById('goggles-panel');
  if (!panelEl) return;

  const gap = 8;
  const panelRect = panelEl.getBoundingClientRect();
  const right = window.innerWidth - fabRect.left + gap;
  let top = fabRect.top + fabRect.height / 2 - panelRect.height / 2;
  const minTop = 12;
  const maxTop = window.innerHeight - panelRect.height - 12;
  top = Math.max(minTop, Math.min(top, maxTop));

  panelEl.style.right = `${right}px`;
  panelEl.style.top = `${top}px`;
}

function togglePanel() {
  if (!panel || panel.style.display === 'none') {
    showPanel();
  } else {
    hidePanel();
  }
}

function createFab(initialRight, initialTop) {
  console.log('[Goggles] createFab called, IS_TOP_FRAME:', IS_TOP_FRAME);
  if (!IS_TOP_FRAME) return;

  const existing = document.getElementById('goggles-fab');
  if (existing) {
    existing.remove();
  }

  const initialFabRight = Number.isFinite(initialRight) ? initialRight : 12;
  const initialFabTop = Number.isFinite(initialTop)
    ? initialTop
    : Math.max(36, Math.round(window.innerHeight / 2));

  fab = document.createElement('button');
  fab.id = 'goggles-fab';
  fab.title = 'Toggle Goggles panel';
  fab.style.position = 'fixed';
  fab.style.top = `${initialFabTop}px`;
  fab.style.right = `${initialFabRight}px`;
  fab.style.width = '48px';
  fab.style.height = '48px';
  fab.style.borderRadius = '50%';
  fab.style.border = '1px solid #00d4ff';
  fab.style.backgroundColor = '#0b0d10';
  fab.style.backgroundImage = `url('${browser.runtime.getURL('icons/goggles.png')}')`;
  fab.style.backgroundSize = 'cover';
  fab.style.backgroundPosition = 'center';
  fab.style.boxShadow = '0 0 0 1px rgba(0,0,0,0.4), 0 4px 14px rgba(0,0,0,0.5), 0 0 14px rgba(0, 212, 255, 0.35)';
  fab.style.cursor = 'pointer';
  fab.style.zIndex = '2147483647';
  fab.style.padding = '0';
  fab.style.boxSizing = 'border-box';
  fab.style.transform = 'translateY(-50%) scale(1)';
  fab.style.transition = 'transform 0.15s ease, box-shadow 0.15s ease';

  let isDragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let startRight = 0;
  let startTop = 0;
  const dragThreshold = 5;

  fab.addEventListener('mouseenter', () => {
    if (isDragging) return;
    fab.style.transform = fab.style.transform.includes('translateY(-50%)')
      ? 'translateY(-50%) scale(1.08)'
      : 'scale(1.08)';
    fab.style.boxShadow = '0 0 0 1px rgba(0,0,0,0.4), 0 6px 20px rgba(0,0,0,0.55), 0 0 22px rgba(0, 212, 255, 0.55)';
  });
  fab.addEventListener('mouseleave', () => {
    if (isDragging) return;
    fab.style.transform = fab.style.transform.includes('translateY(-50%)')
      ? 'translateY(-50%) scale(1)'
      : 'scale(1)';
    fab.style.boxShadow = '0 0 0 1px rgba(0,0,0,0.4), 0 4px 14px rgba(0,0,0,0.5), 0 0 14px rgba(0, 212, 255, 0.35)';
  });

  function onMouseMove(event) {
    if (!isDragging) return;
    const dx = event.clientX - dragStartX;
    const dy = event.clientY - dragStartY;
    const size = 48;
    const maxRight = window.innerWidth - size;
    const maxTop = window.innerHeight - size;
    const rawRight = startRight - dx;
    const rawTop = startTop + dy;
    fab.style.right = `${Math.max(0, Math.min(rawRight, maxRight))}px`;
    fab.style.top = `${Math.max(0, Math.min(rawTop, maxTop))}px`;
    fab.style.transform = 'scale(1)';
    positionPanel();
  }

  function onMouseUp() {
    if (!isDragging) return;
    isDragging = false;
    fab.style.transition = 'transform 0.15s ease, box-shadow 0.15s ease';
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('mouseup', onMouseUp);
    const right = parseFloat(fab.style.right) || 12;
    const top = parseFloat(fab.style.top) || 50;
    saveUiState({ fabRight: right, fabTop: top });
  }

  fab.addEventListener('mousedown', (event) => {
    isDragging = true;
    dragStartX = event.clientX;
    dragStartY = event.clientY;
    const rect = fab.getBoundingClientRect();
    startRight = window.innerWidth - rect.right;
    startTop = rect.top;
    fab.style.transition = 'none';
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  });

  fab.addEventListener('click', (event) => {
    if (Math.abs(event.clientX - dragStartX) > dragThreshold || Math.abs(event.clientY - dragStartY) > dragThreshold) {
      return;
    }
    event.stopPropagation();
    if (_annotationMode) {
      setAnnotationMode(false);
    } else {
      togglePanel();
    }
  });

  document.body.appendChild(fab);
  console.log('[Goggles] FAB created at', fab.getBoundingClientRect());
}

function bindPanelEvents() {
  const root = panelRoot;
  root.getElementById('goggles-toggle-mode').addEventListener('click', toggleAnnotationModeFromPanel);
  root.getElementById('goggles-save-token').addEventListener('click', saveTokenFromPanel);
  root.getElementById('goggles-pick-workdir').addEventListener('click', pickWorkDirFromPanel);
  root.getElementById('goggles-workdir').addEventListener('change', saveWorkDirFromPanel);
  root.getElementById('goggles-clear-session').addEventListener('click', clearSessionFromPanel);
  root.getElementById('goggles-send').addEventListener('click', sendAnnotationsFromPanel);
  root.getElementById('goggles-close-panel').addEventListener('click', closePanel);
}

async function loadPanelSettings() {
  const stored = await browser.storage.local.get(['gogglesToken', 'gogglesWorkDir']);
  const tokenInput = panelRoot.getElementById('goggles-token');
  if (tokenInput) tokenInput.value = stored.gogglesToken ?? '';
  const workDirInput = panelRoot.getElementById('goggles-workdir');
  if (workDirInput) workDirInput.value = stored.gogglesWorkDir ?? '';
}

async function saveTokenFromPanel() {
  const tokenInput = panelRoot.getElementById('goggles-token');
  const feedback = panelRoot.getElementById('goggles-token-feedback');
  const token = tokenInput.value.trim();

  try {
    await browser.storage.local.set({ gogglesToken: token });
    feedback.textContent = 'token saved';
    feedback.className = 'token-feedback success';
    setTimeout(() => {
      feedback.textContent = '';
      feedback.className = 'token-feedback';
    }, 3000);
  } catch (error) {
    feedback.textContent = `couldn't save token: ${error.message}`;
    feedback.className = 'token-feedback error';
  }
}

async function saveWorkDirFromPanel() {
  const workDirInput = panelRoot.getElementById('goggles-workdir');
  const workDir = workDirInput.value.trim();
  try {
    await browser.storage.local.set({ gogglesWorkDir: workDir });
  } catch (error) {
    console.error('[Goggles] Failed to save workDir:', error);
  }
}

async function pickWorkDirFromPanel() {
  const input = panelRoot.getElementById('goggles-workdir');
  const feedback = panelRoot.getElementById('goggles-workdir-feedback');
  const button = panelRoot.getElementById('goggles-pick-workdir');
  button.disabled = true;

  try {
    const response = await browser.runtime.sendMessage({ type: 'PICK_DIRECTORY' });
    if (response?.cancelled) {
      feedback.textContent = 'cancelled';
      feedback.className = 'token-feedback';
    } else if (response?.success === false) {
      throw new Error(response.error ?? 'Unknown error');
    } else if (response?.path) {
      input.value = response.path;
      await browser.storage.local.set({ gogglesWorkDir: response.path });
      feedback.textContent = 'folder selected';
      feedback.className = 'token-feedback success';
    } else {
      throw new Error('No directory returned');
    }
  } catch (error) {
    console.error('[Goggles] Failed to pick directory:', error);
    feedback.textContent = `couldn't pick folder: ${error.message}`;
    feedback.className = 'token-feedback error';
  } finally {
    button.disabled = false;
    setTimeout(() => {
      feedback.textContent = '';
      feedback.className = 'token-feedback';
    }, 3000);
  }
}

async function clearSessionFromPanel() {
  const button = panelRoot.getElementById('goggles-clear-session');
  const feedback = panelRoot.getElementById('goggles-token-feedback');
  const originalText = button.textContent;
  button.disabled = true;
  button.textContent = 'Clearing...';

  try {
    const response = await browser.runtime.sendMessage({ type: 'CLEAR_SESSION' });
    if (response?.success) {
      feedback.textContent = 'screenshots cleared';
      feedback.className = 'token-feedback success';
      clearResponse();
      browser.runtime.sendMessage({ type: 'STOP_RESPONSE_POLL' });
    } else {
      throw new Error(response?.error ?? 'Unknown error');
    }
  } catch (error) {
    console.error('[Goggles] Failed to clear session:', error);
    feedback.textContent = `couldn't clear: ${error.message}`;
    feedback.className = 'token-feedback error';
  } finally {
    button.disabled = false;
    button.textContent = originalText;
    setTimeout(() => {
      feedback.textContent = '';
      feedback.className = 'token-feedback';
    }, 3000);
  }
}

async function toggleAnnotationModeFromPanel() {
  try {
    const response = await browser.runtime.sendMessage({ type: 'TOGGLE_ANNOTATION_MODE' });
    _annotationMode = response.enabled ?? !_annotationMode;
    updatePanelUI();
  } catch (error) {
    console.error('[Goggles] Failed to toggle mode from panel:', error);
  }
}

async function sendAnnotationsFromPanel() {
  const sendButton = panelRoot.getElementById('goggles-send');
  const status = panelRoot.getElementById('goggles-status');
  sendButton.disabled = true;
  sendButton.textContent = 'sending...';

  const pinsToSend = Array.from(pins.values()).map((entry) => entry.pin);
  if (pinsToSend.length === 0) {
    status.textContent = 'no pins to send yet';
    status.className = 'status disconnected';
    sendButton.disabled = false;
    sendButton.textContent = 'send';
    return;
  }

  const workDirInput = panelRoot.getElementById('goggles-workdir');
  const workDir = workDirInput?.value?.trim() || undefined;

  try {
    const response = await browser.runtime.sendMessage({ type: 'SEND_ANNOTATIONS', pins: pinsToSend, workDir });
    if (response?.success) {
      status.textContent = 'sent!';
      status.className = 'status connected';
      pins.clear();
      updatePanelPinList();
      if (response.sessionId) {
        setResponseLoading(response.sessionId);
        browser.runtime
          .sendMessage({ type: 'START_RESPONSE_POLL', sessionId: response.sessionId })
          .then((pollResult) => {
            if (pollResult?.started === false) {
              setResponseError(`couldn't start response polling: ${pollResult.error}`);
            }
          })
          .catch((error) => {
            console.error('[Goggles] Failed to start response poll:', error);
            setResponseError(`couldn't start response polling: ${error.message}`);
          });
      }
    } else {
      throw new Error(response?.error ?? 'Unknown error');
    }
  } catch (error) {
    console.error('[Goggles] Failed to send annotations:', error);
    status.textContent = `couldn't send: ${error.message}`;
    status.className = 'status disconnected';
  } finally {
    sendButton.disabled = false;
    sendButton.textContent = 'Send';
  }
}

async function checkServerHealth() {
  if (!panelRoot) return;
  const status = panelRoot.getElementById('goggles-status');
  try {
    const response = await fetch('http://127.0.0.1:8765/api/health');
    if (response.ok) {
      status.textContent = 'online';
      status.className = 'status connected';
    } else {
      throw new Error('Health check failed');
    }
  } catch {
    status.textContent = 'offline';
    status.className = 'status disconnected';
  }
}

function updatePanelUI() {
  if (!panelRoot) return;
  const toggle = panelRoot.getElementById('goggles-toggle-mode');
  toggle.textContent = _annotationMode ? 'done' : 'start tagging';
  toggle.classList.toggle('active', _annotationMode);
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text ?? '';
  return div.innerHTML;
}

function renderMarkdown(markdown) {
  if (!markdown) return '';
  let text = String(markdown);

  // Normalize line endings.
  text = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  // Escape HTML so user content cannot inject scripts.
  text = escapeHtml(text);

  // Code blocks (```...```).
  text = text.replace(/```([a-zA-Z0-9]*)(\n[\s\S]*?)```/g, (_match, _lang, code) => {
    const cleaned = code.replace(/^\n/, '').replace(/\n$/, '');
    return `<pre><code>${cleaned}</code></pre>`;
  });

  // Inline code (`...`).
  text = text.replace(/`([^`]+)`/g, '<code>$1</code>');

  // Headers.
  text = text.replace(/^###### (.*$)/gim, '<h6>$1</h6>');
  text = text.replace(/^##### (.*$)/gim, '<h5>$1</h5>');
  text = text.replace(/^#### (.*$)/gim, '<h4>$1</h4>');
  text = text.replace(/^### (.*$)/gim, '<h3>$1</h3>');
  text = text.replace(/^## (.*$)/gim, '<h2>$1</h2>');
  text = text.replace(/^# (.*$)/gim, '<h1>$1</h1>');

  // Bold and italic.
  text = text.replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>');
  text = text.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/\*(.+?)\*/g, '<em>$1</em>');
  text = text.replace(/__(.+?)__/g, '<strong>$1</strong>');
  text = text.replace(/_(.+?)_/g, '<em>$1</em>');

  // Strikethrough.
  text = text.replace(/~~(.+?)~~/g, '<del>$1</del>');

  // Links [text](url).
  text = text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');

  // Horizontal rules.
  text = text.replace(/\n-{3,}\n/g, '\n<hr>\n');
  text = text.replace(/\n\*{3,}\n/g, '\n<hr>\n');

  // Blockquotes.
  text = text.replace(/(^|\n)> ?(.*)/g, (_match, start, quote) => {
    return `${start}<blockquote>${quote}</blockquote>`;
  });

  // Lists: ordered and unordered (single-level).
  const lines = text.split('\n');
  const result = [];
  let inUl = false;
  let inOl = false;
  for (const rawLine of lines) {
    const ulMatch = rawLine.match(/^(\s*)[-*] (.*)$/);
    const olMatch = rawLine.match(/^(\s*)\d+\.\s+(.*)$/);
    if (ulMatch) {
      if (inOl) {
        result.push('</ol>');
        inOl = false;
      }
      if (!inUl) {
        result.push('<ul>');
        inUl = true;
      }
      result.push(`<li>${ulMatch[2]}</li>`);
    } else if (olMatch) {
      if (inUl) {
        result.push('</ul>');
        inUl = false;
      }
      if (!inOl) {
        result.push('<ol>');
        inOl = true;
      }
      result.push(`<li>${olMatch[2]}</li>`);
    } else {
      if (inUl) {
        result.push('</ul>');
        inUl = false;
      }
      if (inOl) {
        result.push('</ol>');
        inOl = false;
      }
      result.push(rawLine);
    }
  }
  if (inUl) result.push('</ul>');
  if (inOl) result.push('</ol>');
  text = result.join('\n');

  // Paragraphs: wrap blocks of text separated by blank lines.
  const blocks = text.split(/\n\n+/);
  text = blocks
    .map((block) => {
      const trimmed = block.trim();
      if (!trimmed) return '';
      if (
        trimmed.startsWith('<h') ||
        trimmed.startsWith('<pre') ||
        trimmed.startsWith('<ul') ||
        trimmed.startsWith('<ol') ||
        trimmed.startsWith('<blockquote') ||
        trimmed.startsWith('<hr')
      ) {
        return block;
      }
      return `<p>${trimmed}</p>`;
    })
    .filter(Boolean)
    .join('\n\n');

  return text;
}

function updatePanelPinList() {
  if (!panelRoot) return;
  const list = panelRoot.getElementById('goggles-pin-list');
  const count = panelRoot.getElementById('goggles-pin-count');
  list.innerHTML = '';

  if (count) count.textContent = String(pins.size);

  if (pins.size === 0) {
    list.innerHTML = '<li class="empty">No pins yet.</li>';
    return;
  }

  for (const { pin } of pins.values()) {
    const li = document.createElement('li');
    li.className = 'pin-item';
    li.innerHTML = `
      <div class="pin-header">
        <span class="pin-number">#${pin.id.replace('pin-', '')}</span>
        <span class="pin-tag">${pin.element?.tagName ?? '?'}</span>
      </div>
      <div class="pin-comment">${escapeHtml(pin.comment) || '<em>no note</em>'}</div>
      <div class="pin-selector"><code>${escapeHtml(pin.element?.selector ?? '')}</code></div>
    `;
    list.appendChild(li);
  }
}

function setResponseStatus(state, label) {
  if (!panelRoot) return;
  const status = panelRoot.getElementById('goggles-response-status');
  if (!status) return;
  status.className = `response-status ${state}`;
  status.textContent = label;
}

const RESPONSE_STATUS_LABELS = {
  idle: 'waiting',
  loading: 'working',
  ready: 'done',
  error: 'oops',
};

function setResponseLoading(sessionId) {
  responseSessionId = sessionId;
  if (!panelRoot) return;
  const windowEl = panelRoot.getElementById('goggles-response-window');
  windowEl.innerHTML = `
    <div class="response-loading">
      <div class="response-spinner"></div>
      <span>thinking about your notes...</span>
    </div>
  `;
  setResponseStatus('loading', RESPONSE_STATUS_LABELS.loading);
}

function setResponseContent(content) {
  if (!panelRoot) return;
  const windowEl = panelRoot.getElementById('goggles-response-window');
  windowEl.innerHTML = renderMarkdown(content);
  setResponseStatus('ready', RESPONSE_STATUS_LABELS.ready);
}

function setResponseError(message) {
  if (!panelRoot) return;
  const windowEl = panelRoot.getElementById('goggles-response-window');
  windowEl.innerHTML = `<div class="response-empty" style="color: #ff6b6b;">${escapeHtml(message)}</div>`;
  setResponseStatus('error', RESPONSE_STATUS_LABELS.error);
}

function clearResponse() {
  responseSessionId = null;
  if (!panelRoot) return;
  const windowEl = panelRoot.getElementById('goggles-response-window');
  windowEl.innerHTML = '<div class="response-empty">your AI buddy\'s responses will show up here.</div>';
  setResponseStatus('idle', RESPONSE_STATUS_LABELS.idle);
}

function createOverlay() {
  if (overlay) return overlay;

  const existing = document.getElementById('goggles-overlay');
  if (existing) {
    existing.remove();
  }

  overlay = document.createElement('div');
  overlay.id = 'goggles-overlay';
  overlay.style.position = 'fixed';
  overlay.style.inset = '0';
  overlay.style.zIndex = '2147483645';
  overlay.style.pointerEvents = 'none';
  overlay.style.backgroundColor = 'transparent';

  highlightBox = document.createElement('div');
  highlightBox.id = 'goggles-highlight';
  highlightBox.style.position = 'fixed';
  highlightBox.style.border = '2px solid #3b82f6';
  highlightBox.style.backgroundColor = 'rgba(59, 130, 246, 0.1)';
  highlightBox.style.borderRadius = '3px';
  highlightBox.style.pointerEvents = 'none';
  highlightBox.style.display = 'none';
  overlay.appendChild(highlightBox);

  tagBubble = document.createElement('div');
  tagBubble.id = 'goggles-tag-bubble';
  tagBubble.style.position = 'fixed';
  tagBubble.style.backgroundColor = '#3b82f6';
  tagBubble.style.color = 'white';
  tagBubble.style.fontSize = '11px';
  tagBubble.style.fontFamily = 'monospace';
  tagBubble.style.padding = '2px 6px';
  tagBubble.style.borderRadius = '4px';
  tagBubble.style.pointerEvents = 'none';
  tagBubble.style.display = 'none';
  tagBubble.style.whiteSpace = 'nowrap';
  overlay.appendChild(tagBubble);

  document.body.appendChild(overlay);

  overlay.addEventListener('mousemove', handleMouseMove);
  overlay.addEventListener('click', handleClick);

  console.log('[Goggles] Overlay created');
  return overlay;
}

function getElementAtPoint(x, y) {
  if (!overlay) return null;
  overlay.style.pointerEvents = 'none';
  const element = document.elementFromPoint(x, y);
  overlay.style.pointerEvents = 'auto';
  return element;
}

function getDeepestElementAtPoint(x, y) {
  let element = getElementAtPoint(x, y);
  if (!element) return null;

  while (element.shadowRoot) {
    const shadowElement = element.shadowRoot.elementFromPoint(x, y);
    if (!shadowElement || shadowElement === element) break;
    element = shadowElement;
  }

  return element;
}

function handleMouseMove(event) {
  if (!_annotationMode) return;

  const element = getDeepestElementAtPoint(event.clientX, event.clientY);
  if (!element || element === overlay || element === document.body || element === document.documentElement) {
    hideHighlight();
    return;
  }

  const rect = element.getBoundingClientRect();
  highlightBox.style.display = 'block';
  highlightBox.style.left = `${rect.left}px`;
  highlightBox.style.top = `${rect.top}px`;
  highlightBox.style.width = `${rect.width}px`;
  highlightBox.style.height = `${rect.height}px`;

  const selector = generateSelector(element);
  tagBubble.textContent = `${element.tagName.toLowerCase()}${selector ? ` • ${selector}` : ''}`;
  tagBubble.style.display = 'block';
  tagBubble.style.left = `${rect.left}px`;
  tagBubble.style.top = `${rect.top - tagBubble.offsetHeight - 4}px`;
}

function hideHighlight() {
  highlightBox.style.display = 'none';
  tagBubble.style.display = 'none';
}

function handleClick(event) {
  if (!_annotationMode) {
    console.log('[Goggles] Click ignored, annotation mode off');
    return;
  }
  event.preventDefault();
  event.stopPropagation();

  const element = getDeepestElementAtPoint(event.clientX, event.clientY);
  if (!element || element === overlay || element === document.body || element === document.documentElement) {
    console.log('[Goggles] Click ignored, no valid element');
    return;
  }

  console.log('[Goggles] Element clicked:', element.tagName);
  openCommentCard(element, event.clientX, event.clientY);
}

function getComputedStylesWhitelist(element) {
  const computed = window.getComputedStyle(element);
  const styles = {};
  for (const property of COMPUTED_STYLE_WHITELIST) {
    const value = computed.getPropertyValue(property);
    if (value && value !== 'auto' && value !== 'normal' && value !== '0px' && value !== 'rgba(0, 0, 0, 0)') {
      styles[property] = value;
    }
  }

  for (const prop of computed) {
    if (prop.startsWith('--')) {
      styles[prop] = computed.getPropertyValue(prop);
    }
  }

  return styles;
}

function captureElementContext(element) {
  const rect = element.getBoundingClientRect();
  const attributes = {};
  for (const attr of element.attributes) {
    attributes[attr.name] = attr.value;
  }

  return {
    selector: generateSelector(element),
    xpath: generateXPath(element),
    tagName: element.tagName,
    textContent: (element.textContent ?? '').trim().slice(0, 200),
    attributes,
    computedStyles: getComputedStylesWhitelist(element),
    boundingBox: {
      x: Math.round(rect.left),
      y: Math.round(rect.top),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
    },
    domPath: generateDomPath(element),
    sourceMap: getSourceMapForElement(element),
  };
}

function openCommentCard(element, x, y) {
  if (activeCommentCard) {
    activeCommentCard.remove();
  }

  const context = captureElementContext(element);
  const pinId = `pin-${pins.size + 1}`;

  const card = document.createElement('div');
  card.className = 'goggles-comment-card';
  card.style.position = 'fixed';
  card.style.left = `${Math.min(x + 12, window.innerWidth - 320)}px`;
  card.style.top = `${Math.min(y + 12, window.innerHeight - 200)}px`;
  card.style.zIndex = '2147483647';
  card.style.backgroundColor = '#1a1a1a';
  card.style.border = '1px solid #333';
  card.style.borderRadius = '8px';
  card.style.padding = '12px';
  card.style.width = '300px';
  card.style.color = '#e5e5e5';
  card.style.fontFamily = 'system-ui, sans-serif';
  card.style.fontSize = '13px';
  card.style.boxShadow = '0 10px 25px rgba(0,0,0,0.5)';

  card.innerHTML = `
    <div style="font-weight: 600; margin-bottom: 8px;">Context: ${context.selector}</div>
    <textarea class="goggles-comment-input" placeholder="What do you want the agent to know?" style="width: 100%; min-height: 60px; background: #0f0f0f; color: #e5e5e5; border: 1px solid #333; border-radius: 4px; padding: 8px; font-size: 13px; resize: vertical;"></textarea>
    <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 8px;">
      <select class="goggles-comment-type" style="background: #0f0f0f; color: #e5e5e5; border: 1px solid #333; border-radius: 4px; padding: 4px;">
        <option value="general" selected>general</option>
        <option value="style">style</option>
        <option value="content">content</option>
        <option value="layout">layout</option>
        <option value="interaction">interaction</option>
        <option value="other">other</option>
      </select>
      <div style="display: flex; gap: 8px;">
        <button class="goggles-cancel" style="background: transparent; border: 1px solid #333; color: #e5e5e5; border-radius: 4px; padding: 4px 10px; cursor: pointer;">Cancel</button>
        <button class="goggles-save" style="background: #3b82f6; border: none; color: white; border-radius: 4px; padding: 4px 10px; cursor: pointer;">Save</button>
      </div>
    </div>
  `;

  const textarea = card.querySelector('.goggles-comment-input');
  const typeSelect = card.querySelector('.goggles-comment-type');

  if (!document.getElementById('goggles-comment-card-styles')) {
    const placeholderStyle = document.createElement('style');
    placeholderStyle.id = 'goggles-comment-card-styles';
    placeholderStyle.textContent = `
      .goggles-comment-input::placeholder {
        color: #666;
        opacity: 1;
      }
    `;
    document.head.appendChild(placeholderStyle);
  }

  card.querySelector('.goggles-cancel').addEventListener('click', () => card.remove());
  card.querySelector('.goggles-save').addEventListener('click', () => {
    const comment = textarea.value.trim();
    const type = typeSelect.value;
    savePin(pinId, element, context, comment, type);
    card.remove();
  });

  document.body.appendChild(card);
  activeCommentCard = card;
  textarea.focus();
}

function savePin(pinId, element, context, comment, type) {
  const pin = {
    id: pinId,
    comment,
    type,
    element: context,
    position: { x: context.boundingBox.x, y: context.boundingBox.y },
  };

  pins.set(pinId, { element, pin });
  renderPin(pinId);
  updatePanelPinList();
}

function renderPin(pinId) {
  const { element } = pins.get(pinId);
  let dot = document.getElementById(`goggles-pin-${pinId}`);
  if (!dot) {
    dot = document.createElement('div');
    dot.id = `goggles-pin-${pinId}`;
    dot.className = 'goggles-pin';
    dot.style.position = 'absolute';
    dot.style.width = '22px';
    dot.style.height = '22px';
    dot.style.backgroundColor = '#3b82f6';
    dot.style.color = 'white';
    dot.style.borderRadius = '999px';
    dot.style.display = 'flex';
    dot.style.alignItems = 'center';
    dot.style.justifyContent = 'center';
    dot.style.fontSize = '11px';
    dot.style.fontWeight = '600';
    dot.style.zIndex = '2147483647';
    dot.style.pointerEvents = 'auto';
    dot.style.cursor = 'pointer';
    dot.style.boxShadow = '0 2px 6px rgba(0,0,0,0.4)';
    dot.textContent = pinId.replace('pin-', '');
    overlay.appendChild(dot);
  }

  const rect = element.getBoundingClientRect();
  const number = parseInt(pinId.replace('pin-', ''), 10);
  const offset = (number - 1) * 10;
  dot.style.left = `${rect.left + offset}px`;
  dot.style.top = `${rect.top - 26}px`;
}

function updateAllPinPositions() {
  for (const pinId of pins.keys()) {
    renderPin(pinId);
  }
}

function setAnnotationMode(enabled) {
  _annotationMode = enabled;
  const el = createOverlay();
  el.style.display = 'block';
  el.style.pointerEvents = enabled ? 'auto' : 'none';
  el.style.backgroundColor = enabled ? 'rgba(59, 130, 246, 0.05)' : 'transparent';

  console.log('[Goggles] Annotation mode', enabled ? 'enabled' : 'disabled');

  if (enabled) {
    hidePanel();
  } else {
    hideHighlight();
    if (activeCommentCard) {
      activeCommentCard.remove();
      activeCommentCard = null;
    }
    showPanel();
  }

  updatePanelUI();
}

function exitAnnotationModeOnEscape(event) {
  if (event.key === 'Escape' && _annotationMode) {
    setAnnotationMode(false);
  }
}

async function saveUiState(updates) {
  try {
    const current = await browser.storage.local.get(['panelVisible', 'fabRight', 'fabTop']);
    await browser.storage.local.set({ ...current, ...updates });
  } catch (error) {
    console.error('[Goggles] Failed to save UI state:', error);
  }
}

async function fetchUiState() {
  try {
    const state = await browser.runtime.sendMessage({ type: 'GET_UI_STATE' });
    return state ?? { active: false, panelVisible: false, fabRight: 12, fabTop: undefined };
  } catch (error) {
    console.error('[Goggles] Failed to fetch UI state:', error);
    return { active: false, panelVisible: false, fabRight: 12, fabTop: undefined };
  }
}

function activateGoggles(panelVisible = true) {
  createOverlay();
  if (IS_TOP_FRAME) {
    createPanel();
    createFab();
    if (panelVisible) {
      showPanel();
    } else {
      hidePanel();
    }
  }
}

function deactivateGoggles() {
  if (healthCheckInterval) {
    clearInterval(healthCheckInterval);
    healthCheckInterval = null;
  }
  panel?.remove();
  panel = null;
  panelRoot = null;
  fab?.remove();
  fab = null;
  overlay?.remove();
  overlay = null;
  _annotationMode = false;
}

async function requestDeactivateGoggles() {
  deactivateGoggles();
  try {
    await browser.runtime.sendMessage({ type: 'DEACTIVATE_GOGGLES' });
  } catch (error) {
    console.error('[Goggles] Failed to notify background of deactivation:', error);
  }
}

browser.runtime.onMessage.addListener((message) => {
  console.log('[Goggles] Content script received:', message.type);
  if (message.type === 'SET_ANNOTATION_MODE') {
    setAnnotationMode(message.enabled);
  }
  if (message.type === 'PINS_CLEARED') {
    for (const pinId of pins.keys()) {
      const dot = document.getElementById(`goggles-pin-${pinId}`);
      dot?.remove();
    }
    pins.clear();
    updatePanelPinList();
  }
  if (message.type === 'RESPONSE_READY') {
    console.log('[Goggles] Response ready received for session', message.sessionId);
    if (message.sessionId === responseSessionId) {
      setResponseContent(message.content);
    }
  }
  if (message.type === 'RESPONSE_ERROR') {
    console.log('[Goggles] Response error received for session', message.sessionId, message.error);
    if (message.sessionId === responseSessionId) {
      setResponseError(message.error);
    }
  }
  if (message.type === 'ACTIVATE_GOGGLES') {
    activateGoggles(true);
  }
  if (message.type === 'DEACTIVATE_GOGGLES') {
    deactivateGoggles();
  }
});

window.addEventListener('scroll', updateAllPinPositions);
window.addEventListener('resize', () => {
  updateAllPinPositions();
  clampFab();
});
document.addEventListener('keydown', exitAnnotationModeOnEscape);

function clampFab() {
  if (!fab || fab.style.display === 'none') return;
  const size = 48;
  const currentRight = parseFloat(fab.style.right) || 0;
  const currentTop = parseFloat(fab.style.top) || 0;
  const maxRight = window.innerWidth - size;
  const maxTop = window.innerHeight - size;
  fab.style.right = `${Math.max(0, Math.min(currentRight, maxRight))}px`;
  fab.style.top = `${Math.max(0, Math.min(currentTop, maxTop))}px`;
  positionPanel();
}

window.addEventListener('beforeunload', (event) => {
  if (_annotationMode && pins.size > 0) {
    event.preventDefault();
    event.returnValue = 'You have unsent annotations. Are you sure you want to leave?';
  }
});

console.log('[Goggles] Initializing content script, IS_TOP_FRAME:', IS_TOP_FRAME);
(async () => {
  try {
    const state = await fetchUiState();
    if (!state.active) return;

    activateGoggles(state.panelVisible);
  } catch (error) {
    console.error('[Goggles] Failed to initialize overlay/panel:', error);
  }
})();
