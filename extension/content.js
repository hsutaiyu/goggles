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
      <span id="goggles-status" class="status disconnected">offline</span>
      <button id="goggles-close-panel" class="close-button" title="Close">×</button>
    </header>
    <button id="goggles-toggle-mode" class="mode-toggle">Enter Annotation Mode</button>
    <section class="settings">
      <div class="token-row">
        <input id="goggles-token" type="password" placeholder="Token" />
        <button id="goggles-save-token" title="Save token">→</button>
      </div>
      <div id="goggles-token-feedback" class="token-feedback"></div>
      <button id="goggles-clear-session" class="clear-session-button" title="Delete local screenshots">Clear local screenshots</button>
    </section>
    <section class="pins">
      <div class="pins-header">
        <h2>Pins</h2>
        <span id="goggles-pin-count" class="pin-count">0</span>
      </div>
      <ul id="goggles-pin-list">
        <li class="empty">No pins yet.</li>
      </ul>
    </section>
    <footer>
      <button id="goggles-send" class="send-button">Send</button>
      <p class="privacy">Local-only screenshots. Avoid sensitive pages.</p>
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
    width: 240px;
    max-height: 50vh;
    min-height: 220px;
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
  footer { margin-top: auto; padding-top: 10px; }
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
  setInterval(checkServerHealth, 5000);

  return panel;
}

function showPanel() {
  const el = createPanel();
  if (el) el.style.display = 'block';
  if (!fab) createFab();
  if (fab) fab.style.display = 'block';
  positionPanel();
}

function hidePanel() {
  if (panel) panel.style.display = 'none';
}

function closePanel() {
  setAnnotationMode(false);
  hidePanel();
  if (fab) fab.style.display = 'none';
  if (overlay) overlay.style.display = 'none';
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

function createFab() {
  console.log('[Goggles] createFab called, IS_TOP_FRAME:', IS_TOP_FRAME);
  if (!IS_TOP_FRAME) return;

  const existing = document.getElementById('goggles-fab');
  if (existing) {
    existing.remove();
  }

  fab = document.createElement('button');
  fab.id = 'goggles-fab';
  fab.title = 'Toggle Goggles panel';
  fab.style.position = 'fixed';
  fab.style.top = '50%';
  fab.style.right = '12px';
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
    togglePanel();
  });

  document.body.appendChild(fab);
  console.log('[Goggles] FAB created at', fab.getBoundingClientRect());
}

function bindPanelEvents() {
  const root = panelRoot;
  root.getElementById('goggles-toggle-mode').addEventListener('click', toggleAnnotationModeFromPanel);
  root.getElementById('goggles-save-token').addEventListener('click', saveTokenFromPanel);
  root.getElementById('goggles-clear-session').addEventListener('click', clearSessionFromPanel);
  root.getElementById('goggles-send').addEventListener('click', sendAnnotationsFromPanel);
  root.getElementById('goggles-close-panel').addEventListener('click', closePanel);
}

async function loadPanelSettings() {
  const stored = await browser.storage.local.get(['gogglesToken']);
  const tokenInput = panelRoot.getElementById('goggles-token');
  if (tokenInput) tokenInput.value = stored.gogglesToken ?? '';
}

async function saveTokenFromPanel() {
  const tokenInput = panelRoot.getElementById('goggles-token');
  const feedback = panelRoot.getElementById('goggles-token-feedback');
  const token = tokenInput.value.trim();

  try {
    await browser.storage.local.set({ gogglesToken: token });
    feedback.textContent = 'Token saved.';
    feedback.className = 'token-feedback success';
    setTimeout(() => {
      feedback.textContent = '';
      feedback.className = 'token-feedback';
    }, 3000);
  } catch (error) {
    feedback.textContent = `Error: ${error.message}`;
    feedback.className = 'token-feedback error';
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
      feedback.textContent = 'Local screenshots cleared.';
      feedback.className = 'token-feedback success';
    } else {
      throw new Error(response?.error ?? 'Unknown error');
    }
  } catch (error) {
    console.error('[Goggles] Failed to clear session:', error);
    feedback.textContent = `Clear failed: ${error.message}`;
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
  sendButton.textContent = 'Sending...';

  const pinsToSend = Array.from(pins.values()).map((entry) => entry.pin);
  if (pinsToSend.length === 0) {
    status.textContent = 'No annotations to send';
    status.className = 'status disconnected';
    sendButton.disabled = false;
    sendButton.textContent = 'Send';
    return;
  }

  try {
    const response = await browser.runtime.sendMessage({ type: 'SEND_ANNOTATIONS', pins: pinsToSend });
    if (response?.success) {
      status.textContent = 'Sent and consumed';
      status.className = 'status connected';
      pins.clear();
      updatePanelPinList();
    } else {
      throw new Error(response?.error ?? 'Unknown error');
    }
  } catch (error) {
    console.error('[Goggles] Failed to send annotations:', error);
    status.textContent = `Send failed: ${error.message}`;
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
  toggle.textContent = _annotationMode ? 'Exit Annotation Mode' : 'Enter Annotation Mode';
  toggle.classList.toggle('active', _annotationMode);
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text ?? '';
  return div.innerHTML;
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
      <div class="pin-comment">${escapeHtml(pin.comment) || '<em>No comment</em>'}</div>
      <div class="pin-selector"><code>${escapeHtml(pin.element?.selector ?? '')}</code></div>
    `;
    list.appendChild(li);
  }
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

  if (!enabled) {
    hideHighlight();
    if (activeCommentCard) {
      activeCommentCard.remove();
      activeCommentCard = null;
    }
  }

  updatePanelUI();
}

browser.runtime.onMessage.addListener((message) => {
  console.log('[Goggles] Content script received:', message.type);
  if (message.type === 'TOGGLE_PANEL') {
    togglePanel();
  }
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
});

window.addEventListener('scroll', updateAllPinPositions);
window.addEventListener('resize', () => {
  updateAllPinPositions();
  clampFab();
});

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
try {
  createOverlay();
  if (IS_TOP_FRAME) {
    createPanel();
    createFab();
    hidePanel();
    if (fab) fab.style.display = 'none';
  }
} catch (error) {
  console.error('[Goggles] Failed to initialize overlay/panel:', error);
}
