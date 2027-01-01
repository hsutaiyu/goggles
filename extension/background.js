const ext = typeof browser !== 'undefined' ? browser : chrome;
const actionApi = ext.action ?? ext.browserAction;

const ACTIVE_SESSIONS = new Map();
const DEFAULT_SERVER_URL = 'http://127.0.0.1:8766';
const LOCAL_SERVER_RE = /^http:\/\/(127\.0\.0\.1|localhost)(:\d{1,5})?$/;

async function getServerUrl() {
  const { gogglesServerUrl } = await ext.storage.local.get(['gogglesServerUrl']);
  const trimmed = typeof gogglesServerUrl === 'string' ? gogglesServerUrl.trim().replace(/\/+$/, '') : '';
  if (trimmed && LOCAL_SERVER_RE.test(trimmed)) {
    return trimmed;
  }
  return DEFAULT_SERVER_URL;
}

async function setAnnotationMode(tabId, enabled) {
  const session = ACTIVE_SESSIONS.get(tabId) ?? { enabled: false, pins: [] };
  session.enabled = enabled;
  ACTIVE_SESSIONS.set(tabId, session);

  try {
    await ext.tabs.sendMessage(tabId, { type: 'SET_ANNOTATION_MODE', enabled });
  } catch (error) {
    console.error('[Goggles] Failed to send SET_ANNOTATION_MODE to tab', tabId, error);
  }
}

async function toggleAnnotationMode(tabId) {
  const current = ACTIVE_SESSIONS.get(tabId);
  const nextEnabled = !current?.enabled;
  await setAnnotationMode(tabId, nextEnabled);
  return nextEnabled;
}

actionApi.onClicked.addListener(async () => {
  const [activeTab] = await ext.tabs.query({ active: true, currentWindow: true });
  if (!activeTab?.id || !isInjectableUrl(activeTab.url)) {
    console.warn('[Goggles] No injectable active tab found');
    return;
  }
  const targetTabId = activeTab.id;

  const state = await ext.storage.local.get(['gogglesActive', 'activeTabId']);
  const isCurrentlyActive = state.gogglesActive && state.activeTabId === targetTabId;

  if (isCurrentlyActive) {
    await ext.storage.local.set({ gogglesActive: false, activeTabId: null });
    try {
      await ext.tabs.sendMessage(targetTabId, { type: 'DEACTIVATE_GOGGLES' });
    } catch {
      // Content script not loaded; state will be picked up on next load.
    }
    return;
  }

  if (state.gogglesActive && state.activeTabId) {
    try {
      await ext.tabs.sendMessage(state.activeTabId, { type: 'DEACTIVATE_GOGGLES' });
    } catch {
      // Previous tab may be gone.
    }
  }

  await ext.storage.local.set({ gogglesActive: true, activeTabId: targetTabId });
  try {
    await ext.tabs.sendMessage(targetTabId, { type: 'ACTIVATE_GOGGLES' });
  } catch {
    // Content script not loaded; state will be picked up on next load.
  }
});

function isInjectableUrl(url) {
  if (!url) return false;
  return !(
    url.startsWith('about:') ||
    url.startsWith('chrome:') ||
    url.startsWith('chrome-extension:') ||
    url.startsWith('edge:') ||
    url.startsWith('brave:') ||
    url.startsWith('moz-extension:') ||
    url.startsWith('data:') ||
    url.startsWith('javascript:')
  );
}

ext.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    if (message.type === 'TOGGLE_ANNOTATION_MODE') {
      const [activeTab] = await ext.tabs.query({ active: true, currentWindow: true });
      if (!activeTab?.id) return;
      const enabled = await toggleAnnotationMode(activeTab.id);
      sendResponse({ enabled });
      return;
    }

    if (message.type === 'CHECK_HEALTH') {
      const result = await checkServerHealth();
      sendResponse(result);
      return;
    }

    if (message.type === 'SEND_ANNOTATIONS') {
      const tabId = sender.tab?.id;
      if (!tabId) return;
      const result = await sendAnnotationsToServer(tabId, message.pins, message.workDir, message.mode);
      sendResponse(result);
      return;
    }

    if (message.type === 'PICK_DIRECTORY') {
      const result = await pickDirectoryOnServer();
      sendResponse(result);
      return;
    }

    if (message.type === 'DEACTIVATE_GOGGLES') {
      await ext.storage.local.set({ gogglesActive: false, activeTabId: null });
      if (sender.tab?.id) {
        try {
          await ext.tabs.sendMessage(sender.tab.id, { type: 'DEACTIVATE_GOGGLES' });
        } catch {
          // Tab may no longer be listening.
        }
      }
      sendResponse({ deactivated: true });
      return;
    }
  })();
  return true;
});

async function checkServerHealth() {
  try {
    const serverUrl = await getServerUrl();
    const response = await fetch(`${serverUrl}/api/health`);
    if (!response.ok) return { online: false };
    const body = await response.json().catch(() => ({}));
    return {
      online: true,
      version: body.version ?? '',
      agent: body.agent ?? '',
    };
  } catch {
    return { online: false };
  }
}

async function pickDirectoryOnServer() {
  try {
    const { gogglesToken } = await ext.storage.local.get(['gogglesToken']);
    if (!gogglesToken) {
      return { success: false, error: 'no server token set. paste it in the sidebar.' };
    }

    const serverUrl = await getServerUrl();
    const response = await fetch(`${serverUrl}/api/pick-directory`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${gogglesToken}` },
    });

    if (!response.ok) {
      const errorText = await response.text();
      if (response.status === 401) {
        return { success: false, error: "that token didn't work. grab the current one from the server console and paste it in." };
      }
      return { success: false, error: `Server error ${response.status}: ${errorText}` };
    }

    return await response.json();
  } catch (error) {
    console.error('[Goggles] Failed to pick directory:', error);
    return { success: false, error: error.message };
  }
}

async function getTabViewportSize(tabId) {
  if (ext.scripting?.executeScript) {
    const results = await ext.scripting.executeScript({
      target: { tabId },
      func: () => ({ width: window.innerWidth, height: window.innerHeight }),
    });
    return results?.[0]?.result ?? { width: 1280, height: 800 };
  }
  const [size] = await ext.tabs.executeScript(tabId, {
    code: '({ width: window.innerWidth, height: window.innerHeight })',
  });
  return size ?? { width: 1280, height: 800 };
}

async function captureTabScreenshot(tab) {
  if (ext.tabs.captureVisibleTab) {
    return await ext.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
  }
  return await ext.tabs.captureTab(tab.id, { format: 'png' });
}

async function sendAnnotationsToServer(tabId, pins, workDir, mode) {
  if (!Array.isArray(pins) || pins.length === 0) {
    return { success: false, error: 'no pins to send yet' };
  }

  try {
    const tab = await ext.tabs.get(tabId);
    const size = await getTabViewportSize(tabId);

    // Capture full-page screenshot
    const globalScreenshotDataUrl = await captureTabScreenshot(tab);
    const globalScreenshot = dataUrlToBase64(globalScreenshotDataUrl);

    // Capture overlay screenshot with pins visible
    await ext.tabs.sendMessage(tabId, { type: 'SET_ANNOTATION_MODE', enabled: true });
    const overlayScreenshotDataUrl = await captureTabScreenshot(tab);
    const annotatedOverlayScreenshot = dataUrlToBase64(overlayScreenshotDataUrl);
    await ext.tabs.sendMessage(tabId, { type: 'SET_ANNOTATION_MODE', enabled: false });

    const payload = {
      sessionId: generateSessionId(),
      timestamp: new Date().toISOString(),
      pageUrl: tab.url,
      pageTitle: tab.title,
      viewport: size,
      userAgent: navigator.userAgent,
      annotations: pins,
      workDir,
      mode: mode === 'ask' ? 'ask' : 'project',
      globalScreenshot,
      annotatedOverlayScreenshot,
    };

    const { gogglesToken } = await ext.storage.local.get(['gogglesToken']);
    if (!gogglesToken) {
      return { success: false, error: 'no server token set. paste it in the sidebar.' };
    }

    const serverUrl = await getServerUrl();
    const response = await fetch(`${serverUrl}/api/annotate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${gogglesToken}`,
      },
      body: JSON.stringify(payload),
    });

    const responseBody = await response.json().catch(() => ({ error: `Server error ${response.status}` }));

    if (!response.ok) {
      if (response.status === 401) {
        return { success: false, error: "that token didn't work. grab the current one from the server console and paste it in." };
      }
      return { success: false, error: responseBody.error ?? responseBody.message ?? `Server error ${response.status}` };
    }

    return {
      success: true,
      sessionId: payload.sessionId,
      agent: responseBody.agent,
      promptPath: responseBody.promptPath,
      output: responseBody.output,
      status: responseBody.status,
    };
  } catch (error) {
    console.error('[Goggles] Failed to send annotations:', error);
    return { success: false, error: error.message };
  }
}

function dataUrlToBase64(dataUrl) {
  const base64 = dataUrl.split(',')[1];
  return base64 ?? '';
}

function generateSessionId() {
  const timestamp = Date.now().toString(36);
  const random = Math.random().toString(36).slice(2, 8);
  return `${timestamp}-${random}`;
}

ext.tabs.onRemoved.addListener(async (tabId) => {
  ACTIVE_SESSIONS.delete(tabId);

  const state = await ext.storage.local.get(['gogglesActive', 'activeTabId']);
  if (state.gogglesActive && state.activeTabId === tabId) {
    await ext.storage.local.set({ gogglesActive: false, activeTabId: null });
  }
});

ext.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === 'complete') {
    const session = ACTIVE_SESSIONS.get(tabId);
    if (session?.enabled) {
      setAnnotationMode(tabId, true).catch(console.error);
    }
  }
});

async function injectIntoTab(tabId) {
  const tab = await ext.tabs.get(tabId);
  if (!isInjectableUrl(tab.url)) {
    return;
  }
  try {
    if (ext.scripting?.executeScript) {
      await ext.scripting.executeScript({
        target: { tabId },
        files: ['lib/selector-generator.js', 'content.js'],
      });
    } else {
      await ext.tabs.executeScript(tabId, { file: 'lib/selector-generator.js', runAt: 'document_idle' });
      await ext.tabs.executeScript(tabId, { file: 'content.js', runAt: 'document_idle' });
    }
  } catch (error) {
    console.warn('[Goggles] Failed to inject into tab', tabId, error.message);
  }
}

async function injectIntoExistingTabs() {
  const tabs = await ext.tabs.query({});
  for (const tab of tabs) {
    if (tab.id) await injectIntoTab(tab.id);
  }
}

ext.runtime.onInstalled?.addListener?.(injectIntoExistingTabs);
