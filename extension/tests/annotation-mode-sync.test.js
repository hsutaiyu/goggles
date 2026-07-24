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
