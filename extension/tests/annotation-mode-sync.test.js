import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const contentSource = readFileSync(join(__dirname, '..', 'content.js'), 'utf-8');
const selectorSource = readFileSync(join(__dirname, '..', 'lib', 'selector-generator.js'), 'utf-8');
const backgroundSource = readFileSync(join(__dirname, '..', 'background.js'), 'utf-8');

function makeContentEnv() {
  const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', {
    runScripts: 'outside-only',
    url: 'https://example.com/',
  });

  const sentMessages = [];
  let runtimeHandler = null;

  dom.window.browser = {
    runtime: {
      getURL: (path) => `moz-extension://mock/${path}`,
      sendMessage: (message) => {
        sentMessages.push(message);
        if (message.type === 'CHECK_HEALTH') {
          return Promise.resolve({ online: true, version: '1.6.0', agent: 'claude' });
        }
        if (message.type === 'SEND_ANNOTATIONS') {
          return Promise.resolve({ success: true, output: 'hello from the agent' });
        }
        return Promise.resolve({});
      },
      onMessage: {
        addListener: (fn) => {
          runtimeHandler = fn;
        },
      },
    },
    storage: {
      local: {
        get: async () => ({}),
        set: async () => {},
      },
    },
  };
  dom.window.setInterval = () => 0;
  dom.window.clearInterval = () => {};
  dom.window.setTimeout = () => 0;
  dom.window.fetch = () => Promise.reject(new Error('no server in test'));

  dom.window.eval(selectorSource);
  dom.window.eval(contentSource);

  return { dom, sentMessages, getHandler: () => runtimeHandler };
}

function makeBackgroundEnv() {
  const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', {
    runScripts: 'outside-only',
  });

  const tabsSendCalls = [];
  let runtimeHandler = null;

  dom.window.browser = {
    browserAction: { onClicked: { addListener: () => {} } },
    runtime: {
      onMessage: {
        addListener: (fn) => {
          runtimeHandler = fn;
        },
      },
      onInstalled: { addListener: () => {} },
    },
    tabs: {
      query: async () => [{ id: 1, url: 'https://example.com/' }],
      sendMessage: (tabId, message) => {
        tabsSendCalls.push([tabId, message]);
        return Promise.resolve();
      },
      get: async (id) => ({ id, url: 'https://example.com/', title: 'Example' }),
      onRemoved: { addListener: () => {} },
      onUpdated: { addListener: () => {} },
      executeScript: async () => [{ width: 800, height: 600 }],
      captureTab: async () => 'data:image/png;base64,AAAA',
    },
    storage: {
      local: {
        get: async () => ({}),
        set: async () => {},
      },
    },
  };

  dom.window.eval(backgroundSource);

  const flush = () => new Promise((resolve) => setTimeout(resolve, 10));

  return { dom, tabsSendCalls, getHandler: () => runtimeHandler, flush };
}

describe('annotation-mode message sync (memory-flood regression)', () => {
  let env;

  beforeEach(() => {
    env = makeContentEnv();
  });

  it('content script does not echo SET_ANNOTATION_MODE back to the background', () => {
    // Regression: handling a SET_ANNOTATION_MODE broadcast used to re-send the
    // same message to the background, which rebroadcast it to every frame,
    // which echoed again — an infinite, frame-multiplied message flood.
    const handler = env.getHandler();
    assert.ok(handler, 'runtime message handler registered');

    handler({ type: 'SET_ANNOTATION_MODE', enabled: true });

    const echoes = env.sentMessages.filter((m) => m.type === 'SET_ANNOTATION_MODE');
    assert.equal(echoes.length, 0, `expected no echo, got: ${JSON.stringify(echoes)}`);
  });

  it('background never rebroadcasts a content-originated SET_ANNOTATION_MODE', async () => {
    const bg = makeBackgroundEnv();
    const handler = bg.getHandler();
    assert.ok(handler, 'runtime message handler registered');

    const sendResponse = () => {};
    handler({ type: 'SET_ANNOTATION_MODE', enabled: true }, { tab: { id: 1 } }, sendResponse);
    await bg.flush();

    assert.equal(
      bg.tabsSendCalls.length,
      0,
      `background must not rebroadcast; got: ${JSON.stringify(bg.tabsSendCalls)}`
    );
  });

  it('TOGGLE_ANNOTATION_MODE still broadcasts one state change to the tab', async () => {
    const bg = makeBackgroundEnv();
    const handler = bg.getHandler();

    handler({ type: 'TOGGLE_ANNOTATION_MODE' }, { tab: { id: 1 } }, () => {});
    await bg.flush();

    assert.equal(bg.tabsSendCalls.length, 1);
    const [tabId, message] = bg.tabsSendCalls[0];
    assert.equal(tabId, 1);
    assert.equal(message.type, 'SET_ANNOTATION_MODE');
    assert.equal(message.enabled, true);
  });
});

describe('comment card click-through (pin-under-popup regression)', () => {
  it('clicking inside the comment card does not create a new pin', () => {
    const { dom, getHandler } = makeContentEnv();
    const { document, MouseEvent } = dom.window;
    const handler = getHandler();

    // Activate goggles and enter annotation mode.
    handler({ type: 'ACTIVATE_GOGGLES' });
    handler({ type: 'SET_ANNOTATION_MODE', enabled: true });

    // A plain page element to tag.
    const pageButton = document.createElement('button');
    pageButton.id = 'page-button';
    document.body.appendChild(pageButton);

    // jsdom has no layout; aim the hit test at our page button.
    document.elementFromPoint = () => pageButton;

    const pinCount = () =>
      document.getElementById('goggles-panel-host').shadowRoot.getElementById('goggles-pin-count')
        .textContent;

    // Click the page element -> one pin, comment card opens.
    pageButton.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    assert.equal(pinCount(), '1', 'first click should create exactly one pin');

    const card = document.getElementById('goggles-comment-card');
    assert.ok(card, 'comment card should be open after pinning');

    // Click "save" inside the card -> must NOT create another pin.
    const saveButton = card.querySelector('#goggles-save-comment');
    saveButton.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    assert.equal(pinCount(), '1', 'clicking inside the comment card must not create a pin');
    const pins = document.getElementById('goggles-overlay').querySelectorAll('.goggles-pin');
    assert.equal(pins.length, 1);
  });
});

describe('full teardown (X button) and relaunch', () => {
  it('DEACTIVATE_GOGGLES removes all UI; ACTIVATE_GOGGLES rebuilds it', () => {
    const { dom, getHandler } = makeContentEnv();
    const { document, MouseEvent } = dom.window;
    const handler = getHandler();

    handler({ type: 'ACTIVATE_GOGGLES' });
    handler({ type: 'SET_ANNOTATION_MODE', enabled: true });

    // Drop a pin so the overlay and a pin element exist.
    const pageButton = document.createElement('button');
    document.body.appendChild(pageButton);
    document.elementFromPoint = () => pageButton;
    pageButton.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    assert.ok(document.getElementById('goggles-panel-host'));
    assert.ok(document.getElementById('goggles-fab'));
    assert.ok(document.getElementById('goggles-overlay'));
    assert.ok(document.getElementById('goggles-comment-card'));

    handler({ type: 'DEACTIVATE_GOGGLES' });
    assert.equal(document.getElementById('goggles-panel-host'), null, 'panel removed');
    assert.equal(document.getElementById('goggles-fab'), null, 'FAB removed');
    assert.equal(document.getElementById('goggles-overlay'), null, 'overlay removed');
    assert.equal(document.getElementById('goggles-comment-card'), null, 'comment card removed');

    // Relaunch from the extension menu rebuilds everything.
    handler({ type: 'ACTIVATE_GOGGLES' });
    assert.ok(document.getElementById('goggles-panel-host'), 'panel rebuilt');
    assert.ok(document.getElementById('goggles-fab'), 'FAB rebuilt');
  });
});

describe('ESC exits tagging mode', () => {
  it('Escape during annotation mode requests a toggle', () => {
    const { dom, getHandler, sentMessages } = makeContentEnv();
    const { document, KeyboardEvent } = dom.window;
    const handler = getHandler();

    handler({ type: 'ACTIVATE_GOGGLES' });
    handler({ type: 'SET_ANNOTATION_MODE', enabled: true });

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));

    const toggles = sentMessages.filter((m) => m.type === 'TOGGLE_ANNOTATION_MODE');
    assert.equal(toggles.length, 1, 'ESC should request exactly one toggle');
  });

  it('Escape outside annotation mode does nothing', () => {
    const { dom, getHandler, sentMessages } = makeContentEnv();
    const { document, KeyboardEvent } = dom.window;
    const handler = getHandler();

    handler({ type: 'ACTIVATE_GOGGLES' });
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));

    const toggles = sentMessages.filter((m) => m.type === 'TOGGLE_ANNOTATION_MODE');
    assert.equal(toggles.length, 0);
  });
});

describe('ask mode', () => {
  it('hides workdir + categories and sends mode=ask, then shows the reply', async () => {
    const { dom, getHandler, sentMessages } = makeContentEnv();
    const { document, MouseEvent } = dom.window;
    const handler = getHandler();
    const shadow = () => document.getElementById('goggles-panel-host').shadowRoot;

    handler({ type: 'ACTIVATE_GOGGLES' });
    // Let loadPanelSettings finish applying the stored mode before we switch.
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Switch to ask mode.
    shadow().getElementById('goggles-mode-ask').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    assert.equal(shadow().querySelector('.workdir-row').style.display, 'none', 'workdir hidden');
    assert.equal(shadow().getElementById('goggles-send').textContent, 'ask');
    assert.equal(shadow().getElementById('goggles-response-section').hidden, false, 'response area visible');

    // Tag something.
    handler({ type: 'SET_ANNOTATION_MODE', enabled: true });
    const pageButton = document.createElement('button');
    document.body.appendChild(pageButton);
    document.elementFromPoint = () => pageButton;
    pageButton.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

    // Comment card has no category dropdown in ask mode.
    const card = document.getElementById('goggles-comment-card');
    assert.ok(card);
    assert.equal(card.querySelector('#goggles-comment-type').style.display, 'none', 'no categories');
    card.querySelector('#goggles-comment-input').value = 'what does this button do?';
    card.querySelector('#goggles-save-comment').dispatchEvent(new MouseEvent('click', { bubbles: true }));

    // Exit tagging and ask.
    handler({ type: 'SET_ANNOTATION_MODE', enabled: false });
    shadow().getElementById('goggles-send').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 10));

    const send = sentMessages.find((m) => m.type === 'SEND_ANNOTATIONS');
    assert.ok(send, 'SEND_ANNOTATIONS sent');
    assert.equal(send.mode, 'ask');
    assert.equal(send.workDir, '', 'no directory in ask mode');
    assert.equal(send.pins[0].comment, 'what does this button do?');

    // The reply lands in the response area.
    assert.equal(shadow().getElementById('goggles-response-text').textContent, 'hello from the agent');
  });
});

describe('background-routed health check and configurable server URL', () => {
  it('content script checks health via background script instead of page fetch', async () => {
    const { dom, getHandler, sentMessages } = makeContentEnv();
    let pageFetchCalls = 0;
    dom.window.fetch = () => {
      pageFetchCalls += 1;
      return Promise.reject(new Error('content script must not call page fetch'));
    };

    getHandler()({ type: 'ACTIVATE_GOGGLES' });
    await new Promise((resolve) => setTimeout(resolve, 10));

    assert.equal(pageFetchCalls, 0, 'must not call window.fetch from content script');
    assert.ok(sentMessages.some((m) => m.type === 'CHECK_HEALTH'), 'must send CHECK_HEALTH to background');
    const status = dom.window.document
      .getElementById('goggles-panel-host')
      .shadowRoot.getElementById('goggles-status');
    assert.equal(status.textContent, 'online · claude');
    assert.ok(status.classList.contains('connected'));
  });

  it('background script queries default port 8766 and honors custom gogglesServerUrl', async () => {
    const fetchedUrls = [];
    const storageData = {};
    const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { runScripts: 'outside-only' });
    let runtimeHandler = null;
    dom.window.fetch = async (url) => {
      fetchedUrls.push(url);
      return { ok: true, json: async () => ({ status: 'ok', version: '1.6.0', agent: 'prompt-only' }) };
    };
    dom.window.browser = {
      browserAction: { onClicked: { addListener: () => {} } },
      runtime: {
        onMessage: { addListener: (fn) => { runtimeHandler = fn; } },
        onInstalled: { addListener: () => {} },
      },
      tabs: {
        query: async () => [],
        sendMessage: async () => {},
        get: async () => ({}),
        onRemoved: { addListener: () => {} },
        onUpdated: { addListener: () => {} },
      },
      storage: {
        local: {
          get: async () => ({ ...storageData }),
          set: async (obj) => Object.assign(storageData, obj),
        },
      },
    };
    dom.window.eval(backgroundSource);

    const checkOnce = () =>
      new Promise((resolve) => {
        runtimeHandler({ type: 'CHECK_HEALTH' }, {}, resolve);
      });

    const res1 = await checkOnce();
    assert.equal(res1.online, true);
    assert.equal(res1.agent, 'prompt-only');
    assert.equal(fetchedUrls[0], 'http://127.0.0.1:8766/api/health');

    storageData.gogglesServerUrl = 'http://localhost:9999/';
    await checkOnce();
    assert.equal(fetchedUrls[1], 'http://localhost:9999/api/health');
  });
});

describe('cross-browser Manifest V3 compatibility (Chrome + Firefox/Zen)', () => {
  it('manifest.json declares unified MV3 fields for Chrome and Firefox/Zen', () => {
    const manifest = JSON.parse(readFileSync(join(__dirname, '..', 'manifest.json'), 'utf-8'));
    assert.equal(manifest.manifest_version, 3);
    assert.equal(manifest.background.service_worker, 'background.js');
    assert.deepEqual(manifest.background.scripts, ['background.js']);
    assert.ok(manifest.permissions.includes('scripting'));
    assert.ok(manifest.action, 'uses MV3 action');
    assert.ok(manifest.commands._execute_action, 'uses MV3 _execute_action command');
    assert.ok(Array.isArray(manifest.web_accessible_resources) && manifest.web_accessible_resources[0].matches);
  });

  it('content and background scripts operate under Chrome-only MV3 globals', async () => {
    const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', {
      runScripts: 'outside-only',
      url: 'https://example.com/',
    });
    const sentMessages = [];
    let contentHandler = null;
    dom.window.chrome = {
      runtime: {
        getURL: (p) => `chrome-extension://mock/${p}`,
        sendMessage: async (m) => {
          sentMessages.push(m);
          return m.type === 'CHECK_HEALTH' ? { online: true, agent: 'codex' } : {};
        },
        onMessage: { addListener: (fn) => { contentHandler = fn; } },
      },
      storage: { local: { get: async () => ({}), set: async () => {} } },
    };
    dom.window.setInterval = () => 0;
    dom.window.clearInterval = () => {};
    dom.window.setTimeout = () => 0;

    dom.window.eval(selectorSource);
    dom.window.eval(contentSource);
    contentHandler({ type: 'ACTIVATE_GOGGLES' });
    await new Promise((r) => setTimeout(r, 10));
    assert.ok(sentMessages.some((m) => m.type === 'CHECK_HEALTH'));

    // Background script with Chrome-only MV3 APIs (action, scripting, captureVisibleTab)
    const bgDom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { runScripts: 'outside-only' });
    let bgHandler = null;
    let captureWindowId = null;
    let scriptingCalled = false;
    bgDom.window.fetch = async () => ({
      ok: true,
      json: async () => ({ status: 'ok', agent: 'codex', output: 'done' }),
    });
    bgDom.window.chrome = {
      action: { onClicked: { addListener: () => {} } },
      runtime: {
        onMessage: { addListener: (fn) => { bgHandler = fn; } },
        onInstalled: { addListener: () => {} },
      },
      scripting: {
        executeScript: async () => {
          scriptingCalled = true;
          return [{ result: { width: 1280, height: 720 } }];
        },
      },
      tabs: {
        query: async () => [{ id: 7, windowId: 42, url: 'https://example.com/' }],
        sendMessage: async () => {},
        get: async () => ({ id: 7, windowId: 42, url: 'https://example.com/', title: 'Example' }),
        captureVisibleTab: async (winId) => {
          captureWindowId = winId;
          return 'data:image/png;base64,BBBB';
        },
        onRemoved: { addListener: () => {} },
        onUpdated: { addListener: () => {} },
      },
      storage: {
        local: {
          get: async () => ({ gogglesToken: 'secret-token' }),
          set: async () => {},
        },
      },
    };
    bgDom.window.eval(backgroundSource);

    const result = await new Promise((resolve) => {
      bgHandler(
        { type: 'SEND_ANNOTATIONS', pins: [{ id: 1, comment: 'check padding' }], workDir: '/repo', mode: 'project' },
        { tab: { id: 7 } },
        resolve,
      );
    });
    assert.equal(result.success, true);
    assert.equal(scriptingCalled, true, 'must use chrome.scripting.executeScript in MV3');
    assert.equal(captureWindowId, 42, 'must use chrome.tabs.captureVisibleTab with windowId');
  });
});
