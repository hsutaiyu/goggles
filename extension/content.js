if (!window.GogglesSelectorGenerator) {
  console.error('[Goggles] Selector generator library not loaded; aborting content script.');
  throw new Error('Goggles selector generator missing');
}

const { generateSelector, generateXPath, generateDomPath } = window.GogglesSelectorGenerator;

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
let currentMode = 'project'; // 'project' | 'ask'
let panel = null;
let panelRoot = null;
let fab = null;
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
    <div class="mode-switch">
      <button id="goggles-mode-project" class="mode-option active" title="annotate a project, agent edits your code">project</button>
      <button id="goggles-mode-ask" class="mode-option" title="just show the AI your screen and chat">ask</button>
    </div>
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
      <div class="server-row">
        <input id="goggles-server-url" type="text" placeholder="http://127.0.0.1:8766" title="Local Goggles server URL" />
      </div>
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
    <div id="goggles-send-status" class="send-status"></div>
    <section class="response" id="goggles-response-section" hidden>
      <h2>agent says</h2>
      <div id="goggles-response-text" class="response-text"></div>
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
    width: 360px;
    height: 75vh;
    min-height: 400px;
    max-height: 92vh;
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
  .mode-switch { display: flex; gap: 6px; margin-bottom: 12px; }
  .mode-option {
    flex: 1;
    background: transparent;
    border: 1px solid rgba(255,255,255,0.12);
    border-radius: 6px;
    color: #8b949e;
    cursor: pointer;
    font-family: inherit;
    font-size: 11px;
    font-weight: 600;
    padding: 6px 0;
    transition: all 0.15s ease;
  }
  .mode-option:hover { color: #c9d1d9; border-color: rgba(255,255,255,0.25); }
  .mode-option.active {
    border-color: rgba(0, 212, 255, 0.6);
    color: #00d4ff;
    background: rgba(0, 212, 255, 0.08);
  }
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
  .server-row { display: flex; gap: 6px; margin-top: 6px; }
  .server-row input {
    background: rgba(255,255,255,0.03);
    border: 1px solid rgba(255,255,255,0.09);
    border-radius: 6px;
    color: #8b949e;
    flex: 1;
    font-family: inherit;
    font-size: 10px;
    padding: 5px 8px;
  }
  .server-row input:focus { outline: none; color: #e6edf3; border-color: rgba(0, 212, 255, 0.6); }
  .token-feedback {
    font-size: 10px;
    margin-top: 5px;
    min-height: 14px;
  }
  .token-feedback.success { color: #3cf0a8; }
  .token-feedback.error { color: #ff6b6b; }
  .pins { flex: 1; display: flex; flex-direction: column; min-height: 0; }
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
  .send-status {
    font-size: 10px;
    min-height: 14px;
    margin-bottom: 8px;
  }
  .send-status.working { color: #00d4ff; }
  .send-status.success { color: #3cf0a8; }
  .send-status.error { color: #ff6b6b; }
  .response { margin-bottom: 10px; }
  .response h2 {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.08em;
    margin: 0 0 6px;
    text-transform: uppercase;
    color: #8b949e;
  }
  .response-text {
    background: rgba(255,255,255,0.04);
    border: 1px solid rgba(255,255,255,0.08);
    border-radius: 8px;
    color: #c9d1d9;
    font-size: 11px;
    line-height: 1.5;
    max-height: 220px;
    overflow-y: auto;
    padding: 10px;
    white-space: pre-wrap;
    word-break: break-word;
  }
  footer {
    margin-top: auto;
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

  return panel;
}

function showPanel() {
  const el = createPanel();
  if (el) el.style.display = 'block';
  if (!fab) createFab();
  if (fab) fab.style.display = 'block';
  positionPanel();
  if (!healthCheckInterval) {
    checkServerHealth();
    healthCheckInterval = setInterval(checkServerHealth, 5000);
  }
}

function hidePanel() {
  if (panel) panel.style.display = 'none';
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
      requestAnnotationModeToggle();
    } else {
      togglePanel();
    }
  });

  document.body.appendChild(fab);
}

function bindPanelEvents() {
  const root = panelRoot;
  root.getElementById('goggles-toggle-mode').addEventListener('click', toggleAnnotationModeFromPanel);
  root.getElementById('goggles-mode-project').addEventListener('click', () => applyMode('project'));
  root.getElementById('goggles-mode-ask').addEventListener('click', () => applyMode('ask'));
  root.getElementById('goggles-save-token').addEventListener('click', saveTokenFromPanel);
  root.getElementById('goggles-pick-workdir').addEventListener('click', pickWorkDirFromPanel);
  root.getElementById('goggles-workdir').addEventListener('change', saveWorkDirFromPanel);
  root.getElementById('goggles-server-url').addEventListener('change', saveServerUrlFromPanel);
  root.getElementById('goggles-send').addEventListener('click', sendAnnotationsFromPanel);
  root.getElementById('goggles-close-panel').addEventListener('click', closePanel);
}

function applyMode(mode) {
  currentMode = mode === 'ask' ? 'ask' : 'project';
  const isAsk = currentMode === 'ask';

  const projectButton = panelRoot?.getElementById('goggles-mode-project');
  const askButton = panelRoot?.getElementById('goggles-mode-ask');
  const workdirRow = panelRoot?.querySelector('.workdir-row');
  const responseSection = panelRoot?.getElementById('goggles-response-section');
  const sendButton = panelRoot?.getElementById('goggles-send');

  if (projectButton) projectButton.classList.toggle('active', !isAsk);
  if (askButton) askButton.classList.toggle('active', isAsk);
  if (workdirRow) workdirRow.style.display = isAsk ? 'none' : 'flex';
  if (responseSection) responseSection.hidden = !isAsk;
  if (sendButton) sendButton.textContent = isAsk ? 'ask' : 'send';

  browser.storage.local.set({ gogglesMode: currentMode }).catch(() => {});
}

async function loadPanelSettings() {
  const stored = await browser.storage.local.get(['gogglesToken', 'gogglesWorkDir', 'gogglesMode', 'gogglesServerUrl']);
  const tokenInput = panelRoot.getElementById('goggles-token');
  if (tokenInput) tokenInput.value = stored.gogglesToken ?? '';
  const workDirInput = panelRoot.getElementById('goggles-workdir');
  if (workDirInput) workDirInput.value = stored.gogglesWorkDir ?? '';
  const serverUrlInput = panelRoot.getElementById('goggles-server-url');
  if (serverUrlInput) serverUrlInput.value = stored.gogglesServerUrl ?? '';
  applyMode(stored.gogglesMode ?? 'project');
}

async function saveServerUrlFromPanel() {
  const input = panelRoot.getElementById('goggles-server-url');
  const raw = input.value.trim().replace(/\/+$/, '');
  try {
    await browser.storage.local.set({ gogglesServerUrl: raw });
    await checkServerHealth();
  } catch (error) {
    console.error('[Goggles] Failed to save server URL:', error);
  }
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
  feedback.textContent = '';
  feedback.className = 'token-feedback';

  try {
    const result = await browser.runtime.sendMessage({ type: 'PICK_DIRECTORY' });
    if (result?.cancelled) {
      feedback.textContent = 'cancelled';
      feedback.className = 'token-feedback';
    } else if (result?.path) {
      input.value = result.path;
      await browser.storage.local.set({ gogglesWorkDir: result.path });
      feedback.textContent = 'directory saved';
      feedback.className = 'token-feedback success';
      setTimeout(() => {
        feedback.textContent = '';
        feedback.className = 'token-feedback';
      }, 3000);
    } else if (result?.error) {
      feedback.textContent = result.error;
      feedback.className = 'token-feedback error';
    }
  } catch (error) {
    feedback.textContent = `couldn't pick directory: ${error.message}`;
    feedback.className = 'token-feedback error';
  } finally {
    button.disabled = false;
  }
}

async function sendAnnotationsFromPanel() {
  const sendButton = panelRoot.getElementById('goggles-send');
  const status = panelRoot.getElementById('goggles-send-status');

  if (pins.size === 0) {
    status.textContent = 'no pins to send yet';
    status.className = 'send-status error';
    return;
  }

  sendButton.disabled = true;
  status.textContent = currentMode === 'ask' ? 'asking...' : 'sending...';
  status.className = 'send-status working';

  const pinArray = Array.from(pins.values());
  const workDir = currentMode === 'ask' ? '' : await getWorkDir();

  try {
    const result = await browser.runtime.sendMessage({
      type: 'SEND_ANNOTATIONS',
      pins: pinArray,
      workDir,
      mode: currentMode,
    });

    if (result.success) {
      if (currentMode === 'ask') {
        status.textContent = '';
        status.className = 'send-status';
        const responseText = panelRoot.getElementById('goggles-response-text');
        const reply = (result.output ?? '').trim();
        responseText.textContent = reply || "(the agent didn't say anything)";
      } else if (result.agent === 'prompt-only') {
        status.textContent = result.promptPath
          ? `saved prompt to ${result.promptPath}`
          : 'saved prompt.md — check server output.';
        status.className = 'send-status success';
      } else {
        status.textContent = 'sent! check the server output or your project files.';
        status.className = 'send-status success';
      }
      clearPins();
    } else {
      status.textContent = `couldn't send: ${result.error}`;
      status.className = 'send-status error';
    }
  } catch (error) {
    status.textContent = `couldn't send: ${error.message}`;
    status.className = 'send-status error';
  } finally {
    sendButton.disabled = false;
  }
}

async function getWorkDir() {
  const stored = await browser.storage.local.get(['gogglesWorkDir']);
  return stored.gogglesWorkDir ?? '';
}

async function checkServerHealth() {
  const status = panelRoot?.getElementById('goggles-status');
  if (!status) return;
  try {
    const response = await browser.runtime.sendMessage({ type: 'CHECK_HEALTH' });
    if (response?.online) {
      status.textContent = response.agent ? `online · ${response.agent}` : 'online';
      status.className = 'status connected';
    } else {
      status.textContent = 'napping';
      status.className = 'status disconnected';
    }
  } catch {
    status.textContent = 'napping';
    status.className = 'status disconnected';
  }
}

function toggleAnnotationModeFromPanel() {
  requestAnnotationModeToggle();
}

async function saveUiState(partial) {
  try {
    await browser.storage.local.set(partial);
  } catch (error) {
    console.error('[Goggles] Failed to save UI state:', error);
  }
}

async function requestDeactivateGoggles() {
  try {
    await browser.runtime.sendMessage({ type: 'DEACTIVATE_GOGGLES' });
  } catch (error) {
    console.error('[Goggles] Failed to deactivate:', error);
  }
}

function setAnnotationMode(enabled) {
  _annotationMode = enabled;

  const button = panelRoot?.getElementById('goggles-toggle-mode');

  if (enabled) {
    document.body.classList.add('goggles-annotation-active');
    hidePanel();
    if (button) {
      button.textContent = 'done';
      button.classList.add('active');
    }
    document.addEventListener('mousemove', onMouseMove, { passive: true });
    document.addEventListener('click', onElementClick, true);
    document.addEventListener('keydown', onAnnotationKeyDown, true);
  } else {
    document.body.classList.remove('goggles-annotation-active');
    showPanel();
    if (button) {
      button.textContent = 'start tagging';
      button.classList.remove('active');
    }
    document.removeEventListener('mousemove', onMouseMove);
    document.removeEventListener('click', onElementClick, true);
    document.removeEventListener('keydown', onAnnotationKeyDown, true);
    closeActiveCommentCard();
    hideHighlight();
  }
}

function onAnnotationKeyDown(event) {
  if (event.key !== 'Escape') return;
  event.preventDefault();
  event.stopPropagation();
  requestAnnotationModeToggle();
}

function closeActiveCommentCard() {
  if (activeCommentCard) {
    activeCommentCard.remove();
    activeCommentCard = null;
  }
}

// Remove every trace of goggles from the page. The content script stays
// loaded, so ACTIVATE_GOGGLES rebuilds the UI fresh from the extension menu.
function teardownGoggles() {
  if (_annotationMode) setAnnotationMode(false);
  closeActiveCommentCard();
  clearPins();
  if (healthCheckInterval) {
    clearInterval(healthCheckInterval);
    healthCheckInterval = null;
  }
  if (overlay) {
    overlay.remove();
    overlay = null;
    highlightBox = null;
    tagBubble = null;
  }
  if (panel) {
    panel.remove();
    panel = null;
    panelRoot = null;
  }
  if (fab) {
    fab.remove();
    fab = null;
  }
}

// Route toggle requests through the background so every frame in the tab
// receives one SET_ANNOTATION_MODE broadcast. The content script must never
// send that message itself: the background would rebroadcast it to all
// frames, each frame would echo it back, and the loop would flood the
// browser with messages (this is what froze Zen at 7+ GB).
async function requestAnnotationModeToggle() {
  try {
    await browser.runtime.sendMessage({ type: 'TOGGLE_ANNOTATION_MODE' });
  } catch (error) {
    console.error('[Goggles] Failed to toggle annotation mode:', error);
  }
}

function ensureOverlay() {
  if (overlay) return overlay;

  overlay = document.createElement('div');
  overlay.id = 'goggles-overlay';
  overlay.style.position = 'fixed';
  overlay.style.top = '0';
  overlay.style.left = '0';
  overlay.style.width = '100vw';
  overlay.style.height = '100vh';
  overlay.style.pointerEvents = 'none';
  overlay.style.zIndex = '2147483645';
  overlay.style.background = 'transparent';
  document.body.appendChild(overlay);

  highlightBox = document.createElement('div');
  highlightBox.id = 'goggles-highlight';
  highlightBox.style.position = 'absolute';
  highlightBox.style.border = '2px solid #3b82f6';
  highlightBox.style.background = 'rgba(59, 130, 246, 0.12)';
  highlightBox.style.borderRadius = '4px';
  highlightBox.style.pointerEvents = 'none';
  highlightBox.style.zIndex = '2147483646';
  highlightBox.style.display = 'none';
  overlay.appendChild(highlightBox);

  tagBubble = document.createElement('div');
  tagBubble.id = 'goggles-tag-bubble';
  tagBubble.style.position = 'absolute';
  tagBubble.style.background = 'rgba(11, 13, 16, 0.95)';
  tagBubble.style.color = '#00d4ff';
  tagBubble.style.border = '1px solid rgba(0, 212, 255, 0.4)';
  tagBubble.style.borderRadius = '6px';
  tagBubble.style.padding = '4px 8px';
  tagBubble.style.fontSize = '11px';
  tagBubble.style.fontWeight = '600';
  tagBubble.style.pointerEvents = 'none';
  tagBubble.style.zIndex = '2147483647';
  tagBubble.style.display = 'none';
  tagBubble.style.whiteSpace = 'nowrap';
  overlay.appendChild(tagBubble);

  return overlay;
}

function onMouseMove(event) {
  if (!_annotationMode) return;
  const target = getTargetElementAt(event.clientX, event.clientY);
  if (!target) {
    hideHighlight();
    return;
  }
  showHighlight(target);
  updateTagBubble(target, event.clientX, event.clientY);
}

function getTargetElementAt(x, y) {
  // The overlay and panel float above the page. To hit the real page element
  // underneath, temporarily hide our own UI layers, run the hit test, then
  // restore them.
  const overlayEl = ensureOverlay();
  const panelHost = document.getElementById('goggles-panel-host');
  const fab = document.getElementById('goggles-fab');
  const savedOverlayVisibility = overlayEl.style.visibility;
  const savedPanelVisibility = panelHost?.style.visibility;
  const savedFabVisibility = fab?.style.visibility;

  overlayEl.style.visibility = 'hidden';
  if (panelHost) panelHost.style.visibility = 'hidden';
  if (fab) fab.style.visibility = 'hidden';

  let target = null;
  try {
    target = document.elementFromPoint(x, y);
  } finally {
    overlayEl.style.visibility = savedOverlayVisibility;
    if (panelHost) panelHost.style.visibility = savedPanelVisibility;
    if (fab) fab.style.visibility = savedFabVisibility;
  }

  return target;
}

function isInsideOurUI(node) {
  if (!node) return false;

  const panelHost = document.getElementById('goggles-panel-host');
  const fab = document.getElementById('goggles-fab');

  let current = node;
  while (current) {
    if (current === panelHost || current === fab || current === overlay || current === activeCommentCard) return true;
    if (current === document.body || current === document.documentElement) return false;
    if (current.parentNode) {
      current = current.parentNode;
    } else if (current.getRootNode?.() instanceof ShadowRoot) {
      const root = current.getRootNode();
      current = root.host ?? null;
    } else {
      break;
    }
  }
  return false;
}

function showHighlight(element) {
  const rect = element.getBoundingClientRect();
  highlightBox.style.display = 'block';
  highlightBox.style.left = `${rect.left}px`;
  highlightBox.style.top = `${rect.top}px`;
  highlightBox.style.width = `${rect.width}px`;
  highlightBox.style.height = `${rect.height}px`;
}

function hideHighlight() {
  if (highlightBox) highlightBox.style.display = 'none';
  if (tagBubble) tagBubble.style.display = 'none';
}

function updateTagBubble(element, x, y) {
  const selector = generateSelector(element);
  const tag = element.tagName?.toLowerCase() ?? 'element';
  tagBubble.textContent = selector || tag;
  tagBubble.style.display = 'block';
  tagBubble.style.left = `${x + 12}px`;
  tagBubble.style.top = `${y + 12}px`;
}

function onElementClick(event) {
  if (!_annotationMode) return;

  // The real click target can be deep inside a shadow root. Get the original
  // target and walk up through shadow boundaries to see if it belongs to our UI.
  const originalTarget = event.composedPath?.()[0] ?? event.target;
  if (isInsideOurUI(originalTarget)) return;

  event.preventDefault();
  event.stopPropagation();

  const element = getTargetElementAt(event.clientX, event.clientY) || event.target;
  const pinId = `pin-${pins.size + 1}`;
  const rect = element.getBoundingClientRect();

  const pin = {
    id: pinId,
    comment: '',
    type: 'other',
    element: {
      selector: generateSelector(element),
      xpath: generateXPath(element),
      tagName: element.tagName?.toUpperCase() ?? '',
      textContent: element.textContent?.trim().slice(0, 200) ?? '',
      attributes: getElementAttributes(element),
      computedStyles: getComputedStyles(element),
      boundingBox: {
        x: Math.round(rect.left + window.scrollX),
        y: Math.round(rect.top + window.scrollY),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      },
      domPath: generateDomPath(element),
    },
    position: { x: event.clientX, y: event.clientY },
  };

  pins.set(pinId, pin);
  renderPin(pin);
  updatePinList();
  openCommentCard(pin);
}

function getElementAttributes(element) {
  const attrs = {};
  if (!element.attributes) return attrs;
  for (const attr of element.attributes) {
    attrs[attr.name] = attr.value;
  }
  return attrs;
}

function getComputedStyles(element) {
  const styles = window.getComputedStyle(element);
  const captured = {};
  for (const property of COMPUTED_STYLE_WHITELIST) {
    const value = styles.getPropertyValue(property);
    if (value && value !== '') {
      captured[property] = value;
    }
  }
  return captured;
}

function renderPin(pin) {
  const overlay = ensureOverlay();
  let pinEl = document.getElementById(`goggles-pin-${pin.id}`);
  if (!pinEl) {
    pinEl = document.createElement('div');
    pinEl.id = `goggles-pin-${pin.id}`;
    pinEl.className = 'goggles-pin';
    pinEl.style.position = 'absolute';
    pinEl.style.width = '22px';
    pinEl.style.height = '22px';
    pinEl.style.borderRadius = '50%';
    pinEl.style.background = '#00d4ff';
    pinEl.style.color = '#000';
    pinEl.style.display = 'flex';
    pinEl.style.alignItems = 'center';
    pinEl.style.justifyContent = 'center';
    pinEl.style.fontSize = '11px';
    pinEl.style.fontWeight = '700';
    pinEl.style.boxShadow = '0 0 0 2px #000, 0 0 10px rgba(0, 212, 255, 0.6)';
    pinEl.style.pointerEvents = 'auto';
    pinEl.style.cursor = 'pointer';
    pinEl.style.zIndex = '2147483647';
    pinEl.addEventListener('click', (event) => {
      event.stopPropagation();
      openCommentCard(pin);
    });
    overlay.appendChild(pinEl);
  }

  const box = pin.element.boundingBox;
  pinEl.textContent = pin.id.replace('pin-', '');
  pinEl.style.left = `${box.x + box.width / 2 - 11 + window.scrollX}px`;
  pinEl.style.top = `${box.y - 11 + window.scrollY}px`;
}

function updatePinList() {
  const list = panelRoot.getElementById('goggles-pin-list');
  const count = panelRoot.getElementById('goggles-pin-count');
  count.textContent = pins.size;

  list.innerHTML = '';
  if (pins.size === 0) {
    list.innerHTML = '<li class="empty">nothing pinned yet — click something!</li>';
    return;
  }

  for (const pin of pins.values()) {
    const li = document.createElement('li');
    li.className = 'pin-item';
    li.innerHTML = `
      <div class="pin-header">
        <span class="pin-number">${pin.id.replace('pin-', '')}</span>
        <span class="pin-tag">${pin.element.tagName.toLowerCase()}</span>
      </div>
      <div class="pin-comment">${pin.comment || '<em>no note</em>'}</div>
      <div class="pin-selector"><code>${pin.element.selector}</code></div>
    `;
    li.addEventListener('click', () => openCommentCard(pin));
    list.appendChild(li);
  }
}

function openCommentCard(pin) {
  if (activeCommentCard) {
    activeCommentCard.remove();
    activeCommentCard = null;
  }

  const card = document.createElement('div');
  card.id = 'goggles-comment-card';
  card.style.position = 'fixed';
  card.style.zIndex = '2147483647';
  card.style.background = 'rgba(11, 13, 16, 0.98)';
  card.style.border = '1px solid rgba(0, 212, 255, 0.4)';
  card.style.borderRadius = '10px';
  card.style.padding = '12px';
  card.style.width = '280px';
  card.style.boxShadow = '0 12px 40px rgba(0,0,0,0.5)';
  card.style.color = '#e6edf3';
  card.style.fontFamily = 'ui-monospace, SFMono-Regular, Menlo, Monaco, monospace';
  card.style.fontSize = '12px';

  const box = pin.element.boundingBox;
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  let left = box.x + box.width + 12 + window.scrollX;
  let top = box.y + window.scrollY;
  if (left + 280 > viewportWidth) {
    left = Math.max(12, box.x - 292 + window.scrollX);
  }
  if (top + 180 > viewportHeight) {
    top = Math.max(12, viewportHeight - 200);
  }
  card.style.left = `${left}px`;
  card.style.top = `${top}px`;

  card.innerHTML = `
    <div style="margin-bottom: 8px; font-weight: 700; color: #00d4ff;">Pin ${pin.id.replace('pin-', '')} — ${pin.element.tagName.toLowerCase()}</div>
    <textarea id="goggles-comment-input" style="width: 100%; min-height: 70px; background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.12); border-radius: 6px; color: #e6edf3; padding: 8px; box-sizing: border-box; font-family: inherit; font-size: 12px; resize: vertical;" placeholder="what's up with this element?"></textarea>
    <div style="margin-top: 8px; display: flex; gap: 8px; align-items: center;">
      <select id="goggles-comment-type" style="background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.12); border-radius: 6px; color: #e6edf3; padding: 6px; font-family: inherit; font-size: 11px;">
        <option value="style">style</option>
        <option value="content">content</option>
        <option value="layout">layout</option>
        <option value="interaction">interaction</option>
        <option value="other">other</option>
      </select>
      <button id="goggles-save-comment" style="margin-left: auto; background: #00d4ff; color: #000; border: none; border-radius: 6px; padding: 6px 12px; font-family: inherit; font-weight: 700; font-size: 11px; cursor: pointer;">save</button>
      <button id="goggles-delete-comment" style="background: transparent; color: #ff6b6b; border: 1px solid #ff6b6b; border-radius: 6px; padding: 6px 10px; font-family: inherit; font-weight: 700; font-size: 11px; cursor: pointer;">delete</button>
    </div>
  `;

  document.body.appendChild(card);
  activeCommentCard = card;

  const input = card.querySelector('#goggles-comment-input');
  input.value = pin.comment;
  input.focus();

  const typeSelect = card.querySelector('#goggles-comment-type');
  // Ask mode has no categories — the note is the whole message.
  if (currentMode === 'ask') {
    typeSelect.style.display = 'none';
  }
  typeSelect.value = pin.type;

  card.querySelector('#goggles-save-comment').addEventListener('click', () => {
    pin.comment = input.value.trim();
    pin.type = typeSelect.value;
    updatePinList();
    card.remove();
    activeCommentCard = null;
  });

  card.querySelector('#goggles-delete-comment').addEventListener('click', () => {
    pins.delete(pin.id);
    const pinEl = document.getElementById(`goggles-pin-${pin.id}`);
    if (pinEl) pinEl.remove();
    updatePinList();
    card.remove();
    activeCommentCard = null;
  });

  // Close on click outside
  setTimeout(() => {
    document.addEventListener('click', function closeOnClickOutside(event) {
      if (!card.contains(event.target)) {
        card.remove();
        activeCommentCard = null;
        document.removeEventListener('click', closeOnClickOutside);
      }
    });
  }, 0);
}

function clearPins() {
  pins.clear();
  const overlay = ensureOverlay();
  const pinElements = overlay.querySelectorAll('.goggles-pin');
  for (const el of pinElements) {
    el.remove();
  }
  updatePinList();
}

browser.runtime.onMessage.addListener((message) => {
  if (message.type === 'ACTIVATE_GOGGLES') {
    showPanel();
  } else if (message.type === 'DEACTIVATE_GOGGLES') {
    teardownGoggles();
  } else if (message.type === 'SET_ANNOTATION_MODE') {
    setAnnotationMode(message.enabled);
  }
});

window.addEventListener('resize', () => {
  for (const pin of pins.values()) {
    renderPin(pin);
  }
});

window.addEventListener('scroll', () => {
  for (const pin of pins.values()) {
    renderPin(pin);
  }
}, { passive: true });
