const ACTIVE_SESSIONS = new Map();
const ACTIVE_POLLS = new Map();
const POLL_INTERVAL_MS = 1500;
const POLL_TIMEOUT_MS = 300000; // 5 minutes

async function setAnnotationMode(tabId, enabled) {
  const session = ACTIVE_SESSIONS.get(tabId) ?? { enabled: false, pins: [] };
  session.enabled = enabled;
  ACTIVE_SESSIONS.set(tabId, session);

  try {
    await browser.tabs.sendMessage(tabId, { type: 'SET_ANNOTATION_MODE', enabled });
    console.log('[Goggles] Annotation mode set to', enabled, 'on tab', tabId);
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

browser.browserAction.onClicked.addListener(async () => {
  const [activeTab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (!activeTab?.id || !isInjectableUrl(activeTab.url)) {
    console.warn('[Goggles] No injectable active tab found');
    return;
  }
  const targetTabId = activeTab.id;

  const state = await browser.storage.local.get(['gogglesActive', 'activeTabId', 'panelVisible']);
  const isCurrentlyActive = state.gogglesActive && state.activeTabId === targetTabId;
  console.log('[Goggles] Browser action clicked, current tab', targetTabId, 'currently active:', isCurrentlyActive);

  if (isCurrentlyActive) {
    await browser.storage.local.set({ gogglesActive: false, activeTabId: null, panelVisible: false });
    try {
      await browser.tabs.sendMessage(targetTabId, { type: 'DEACTIVATE_GOGGLES' });
    } catch {
      // Content script not loaded; state will be picked up on next load.
    }
    return;
  }

  // Deactivate on previous active tab if any.
  if (state.gogglesActive && state.activeTabId) {
    try {
      await browser.tabs.sendMessage(state.activeTabId, { type: 'DEACTIVATE_GOGGLES' });
    } catch {
      // Previous tab may be gone.
    }
  }

  await browser.storage.local.set({ gogglesActive: true, activeTabId: targetTabId, panelVisible: true });
  try {
    await browser.tabs.sendMessage(targetTabId, { type: 'ACTIVATE_GOGGLES' });
  } catch {
    // Content script not loaded; state will be picked up on next load.
  }
});

function isInjectableUrl(url) {
  if (!url) return false;
  return !(
    url.startsWith('about:') ||
    url.startsWith('chrome:') ||
    url.startsWith('moz-extension:') ||
    url.startsWith('data:') ||
    url.startsWith('javascript:')
  );
}

browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    console.log('[Goggles] Background received:', message.type, 'from', sender.tab?.id ? 'tab ' + sender.tab.id : 'panel');

    if (message.type === 'TOGGLE_ANNOTATION_MODE') {
      const [activeTab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (!activeTab?.id) return;
      const enabled = await toggleAnnotationMode(activeTab.id);
      sendResponse({ enabled });
      return;
    }

    if (message.type === 'SET_ANNOTATION_MODE') {
      const [activeTab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (!activeTab?.id) return;
      await setAnnotationMode(activeTab.id, message.enabled);
      sendResponse({ enabled: message.enabled });
      return;
    }

    if (message.type === 'SEND_ANNOTATIONS') {
      const tabId = sender.tab?.id;
      if (!tabId) return;
      const result = await sendAnnotationsToServer(tabId, message.pins, message.workDir);
      sendResponse(result);
      return;
    }

    if (message.type === 'PICK_DIRECTORY') {
      const result = await pickDirectoryOnServer();
      sendResponse(result);
      return;
    }

    if (message.type === 'CLEAR_SESSION') {
      const result = await clearSessionOnServer();
      sendResponse(result);
      return;
    }

    if (message.type === 'START_RESPONSE_POLL') {
      try {
        const tabId = sender.tab?.id;
        if (!tabId) return;
        console.log('[Goggles] Starting response poll for session', message.sessionId, 'on tab', tabId);
        startResponsePoll(tabId, message.sessionId);
        sendResponse({ started: true });
      } catch (error) {
        console.error('[Goggles] Failed to start response poll:', error);
        sendResponse({ started: false, error: error.message });
      }
      return;
    }

    if (message.type === 'STOP_RESPONSE_POLL') {
      const tabId = sender.tab?.id;
      if (!tabId) return;
      stopResponsePoll(tabId);
      sendResponse({ stopped: true });
      return;
    }

    if (message.type === 'GET_UI_STATE') {
      const state = await browser.storage.local.get(['gogglesActive', 'activeTabId', 'panelVisible', 'fabRight', 'fabTop']);
      const active = state.gogglesActive && state.activeTabId === sender.tab?.id;
      sendResponse({
        active,
        panelVisible: active && (state.panelVisible ?? true),
        fabRight: parseFloat(state.fabRight) || 12,
        fabTop: parseFloat(state.fabTop) || undefined,
      });
      return;
    }

    if (message.type === 'DEACTIVATE_GOGGLES') {
      await browser.storage.local.set({ gogglesActive: false, activeTabId: null, panelVisible: false });
      if (sender.tab?.id) {
        try {
          await browser.tabs.sendMessage(sender.tab.id, { type: 'DEACTIVATE_GOGGLES' });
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

async function pickDirectoryOnServer() {
  try {
    const { gogglesToken } = await browser.storage.local.get(['gogglesToken']);
    if (!gogglesToken) {
      return { success: false, error: 'no server token set. paste it in the sidebar.' };
    }

    const response = await fetch('http://127.0.0.1:8765/api/pick-directory', {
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

async function sendAnnotationsToServer(tabId, pins, workDir) {
  if (!Array.isArray(pins) || pins.length === 0) {
    return { success: false, error: 'no pins to send yet' };
  }

  console.log('[Goggles] Sending', pins.length, 'pins from tab', tabId, 'workDir:', workDir);

  try {
    const tab = await browser.tabs.get(tabId);
    const [size] = await browser.tabs.executeScript(tabId, { code: '({ width: window.innerWidth, height: window.innerHeight })' });

    // Capture full-page screenshot
    const globalScreenshotDataUrl = await browser.tabs.captureTab(tabId, { format: 'png' });
    const globalScreenshot = dataUrlToBase64(globalScreenshotDataUrl);

    // Capture overlay screenshot with pins visible, then restore the UI.
    await browser.tabs.sendMessage(tabId, { type: 'SET_ANNOTATION_MODE', enabled: true });
    const overlayScreenshotDataUrl = await browser.tabs.captureTab(tabId, { format: 'png' });
    const annotatedOverlayScreenshot = dataUrlToBase64(overlayScreenshotDataUrl);
    await browser.tabs.sendMessage(tabId, { type: 'SET_ANNOTATION_MODE', enabled: false });

    const payload = {
      sessionId: generateSessionId(),
      timestamp: new Date().toISOString(),
      pageUrl: tab.url,
      pageTitle: tab.title,
      viewport: size,
      userAgent: navigator.userAgent,
      annotations: pins,
      workDir,
      globalScreenshot,
      annotatedOverlayScreenshot,
    };

    const { gogglesToken } = await browser.storage.local.get(['gogglesToken']);
    if (!gogglesToken) {
      return { success: false, error: 'no server token set. paste it in the sidebar.' };
    }

    const response = await fetch('http://127.0.0.1:8765/api/annotate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${gogglesToken}`,
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorText = await response.text();
      if (response.status === 401) {
        throw new Error("that token didn't work. grab the current one from the server console and paste it in.");
      }
      throw new Error(`Server error ${response.status}: ${errorText}`);
    }

    return { success: true, sessionId: payload.sessionId };
  } catch (error) {
    console.error('[Goggles] Failed to send annotations:', error);
    return { success: false, error: error.message };
  }
}

async function fetchResponse(sessionId) {
  try {
    const { gogglesToken } = await browser.storage.local.get(['gogglesToken']);
    if (!gogglesToken) {
      return { ready: false, error: 'no server token set. paste it in the sidebar.' };
    }

    const response = await fetch(`http://127.0.0.1:8765/api/response/${sessionId}`, {
      headers: { Authorization: `Bearer ${gogglesToken}` },
    });

    if (!response.ok) {
      const errorText = await response.text();
      if (response.status === 401) {
        return { ready: false, error: "that token didn't work. grab the current one from the server console and paste it in." };
      }
      return { ready: false, error: `Server error ${response.status}: ${errorText}` };
    }

    const result = await response.json();
    console.log('[Goggles] Poll response:', sessionId, result.ready ? 'ready' : 'not ready');
    return result;
  } catch (error) {
    console.error('[Goggles] Failed to fetch response:', error);
    return { ready: false, error: error.message };
  }
}

function startResponsePoll(tabId, sessionId) {
  stopResponsePoll(tabId);

  const startedAt = Date.now();
  const intervalId = setInterval(async () => {
    const active = ACTIVE_POLLS.get(tabId);
    if (!active || active.sessionId !== sessionId) {
      stopResponsePoll(tabId);
      return;
    }

    if (Date.now() - startedAt > POLL_TIMEOUT_MS) {
      stopResponsePoll(tabId);
      console.log('[Goggles] Response poll timed out for session', sessionId);
      browser.tabs.sendMessage(tabId, {
        type: 'RESPONSE_ERROR',
        sessionId,
        error: "hmm...the agent is taking a while to respond. check the watcher logs for details.",
      }).catch(() => {
        // Tab may no longer be listening.
      });
      return;
    }

    const result = await fetchResponse(sessionId);
    if (result.ready) {
      stopResponsePoll(tabId);
      console.log('[Goggles] Response ready for session', sessionId);
      browser.tabs.sendMessage(tabId, {
        type: 'RESPONSE_READY',
        sessionId,
        content: result.content,
      }).catch(() => {
        // Tab may no longer be listening.
      });
    } else if (result.error) {
      stopResponsePoll(tabId);
      console.log('[Goggles] Response poll error for session', sessionId, result.error);
      browser.tabs.sendMessage(tabId, {
        type: 'RESPONSE_ERROR',
        sessionId,
        error: result.error,
      }).catch(() => {
        // Tab may no longer be listening.
      });
    }
  }, POLL_INTERVAL_MS);

  ACTIVE_POLLS.set(tabId, { sessionId, intervalId });
}

function stopResponsePoll(tabId) {
  const active = ACTIVE_POLLS.get(tabId);
  if (active) {
    clearInterval(active.intervalId);
    ACTIVE_POLLS.delete(tabId);
  }
}

async function clearSessionOnServer() {
  try {
    const { gogglesToken } = await browser.storage.local.get(['gogglesToken']);
    if (!gogglesToken) {
      return { success: false, error: 'Server token not configured' };
    }

    const response = await fetch('http://127.0.0.1:8765/api/clear', {
      method: 'POST',
      headers: { Authorization: `Bearer ${gogglesToken}` },
    });

    if (!response.ok) {
      const errorText = await response.text();
      if (response.status === 401) {
        throw new Error("that token didn't work. grab the current one from the server console and paste it in.");
      }
      throw new Error(`Server error ${response.status}: ${errorText}`);
    }

    return { success: true };
  } catch (error) {
    console.error('[Goggles] Failed to clear session:', error);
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

browser.tabs.onRemoved.addListener(async (tabId) => {
  ACTIVE_SESSIONS.delete(tabId);
  stopResponsePoll(tabId);

  const state = await browser.storage.local.get(['gogglesActive', 'activeTabId']);
  if (state.gogglesActive && state.activeTabId === tabId) {
    await browser.storage.local.set({ gogglesActive: false, activeTabId: null, panelVisible: false });
  }
});

browser.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === 'complete') {
    const session = ACTIVE_SESSIONS.get(tabId);
    if (session?.enabled) {
      setAnnotationMode(tabId, true).catch(console.error);
    }
  }
});

async function injectIntoTab(tabId) {
  const tab = await browser.tabs.get(tabId);
  if (!tab.url || tab.url.startsWith('about:') || tab.url.startsWith('chrome:') || tab.url.startsWith('moz-extension:')) {
    return;
  }
  try {
    await browser.tabs.executeScript(tabId, { file: 'lib/selector-generator.js', runAt: 'document_idle' });
    await browser.tabs.executeScript(tabId, { file: 'lib/source-maps.js', runAt: 'document_idle' });
    await browser.tabs.executeScript(tabId, { file: 'content.js', runAt: 'document_idle' });
    console.log('[Goggles] Injected content scripts into tab', tabId);
  } catch (error) {
    console.warn('[Goggles] Failed to inject into tab', tabId, error.message);
  }
}

async function injectIntoExistingTabs() {
  const tabs = await browser.tabs.query({});
  for (const tab of tabs) {
    if (tab.id) await injectIntoTab(tab.id);
  }
}

browser.runtime.onInstalled?.addListener?.(injectIntoExistingTabs);
browser.runtime.onStartup?.addListener?.(injectIntoExistingTabs);
