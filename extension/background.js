const ACTIVE_SESSIONS = new Map();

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
  if (!activeTab?.id) {
    console.warn('[Goggles] No active tab found');
    return;
  }
  console.log('[Goggles] Browser action clicked for tab', activeTab.id, activeTab.url);
  await togglePanel(activeTab.id);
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

async function ensureContentScriptInjected(tabId) {
  const tab = await browser.tabs.get(tabId);
  if (!isInjectableUrl(tab.url)) {
    throw new Error(`Cannot inject into restricted page: ${tab.url}`);
  }

  const files = ['lib/selector-generator.js', 'lib/source-maps.js', 'content.js'];
  for (const file of files) {
    const results = await browser.tabs.executeScript(tabId, { file, runAt: 'document_idle' });
    console.log('[Goggles] Injected', file, 'into tab', tabId, 'result:', results);
  }
}

async function togglePanel(tabId) {
  try {
    await browser.tabs.sendMessage(tabId, { type: 'TOGGLE_PANEL' });
    console.log('[Goggles] Toggled panel on tab', tabId);
    return;
  } catch (error) {
    console.warn('[Goggles] Panel toggle failed on tab', tabId, error.message);
  }

  try {
    await ensureContentScriptInjected(tabId);
    await browser.tabs.sendMessage(tabId, { type: 'TOGGLE_PANEL' });
    console.log('[Goggles] Toggled panel after injection on tab', tabId);
  } catch (retryError) {
    console.error('[Goggles] Retry failed for tab', tabId, retryError);
  }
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
      const [activeTab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (!activeTab?.id) return;
      const result = await sendAnnotationsToServer(activeTab.id, message.pins);
      sendResponse(result);
      return;
    }

    if (message.type === 'CLEAR_SESSION') {
      const result = await clearSessionOnServer();
      sendResponse(result);
    }
  })();
  return true;
});

async function sendAnnotationsToServer(tabId, pins) {
  if (!Array.isArray(pins) || pins.length === 0) {
    return { success: false, error: 'No annotations to send' };
  }

  console.log('[Goggles] Sending', pins.length, 'pins from tab', tabId);

  try {
    const tab = await browser.tabs.get(tabId);
    const [size] = await browser.tabs.executeScript(tabId, { code: '({ width: window.innerWidth, height: window.innerHeight })' });

    // Capture full-page screenshot
    const globalScreenshotDataUrl = await browser.tabs.captureTab(tabId, { format: 'png' });
    const globalScreenshot = dataUrlToBase64(globalScreenshotDataUrl);

    // Capture overlay screenshot with pins visible
    await browser.tabs.sendMessage(tabId, { type: 'SET_ANNOTATION_MODE', enabled: true });
    const overlayScreenshotDataUrl = await browser.tabs.captureTab(tabId, { format: 'png' });
    const annotatedOverlayScreenshot = dataUrlToBase64(overlayScreenshotDataUrl);

    const payload = {
      sessionId: generateSessionId(),
      timestamp: new Date().toISOString(),
      pageUrl: tab.url,
      pageTitle: tab.title,
      viewport: size,
      userAgent: navigator.userAgent,
      annotations: pins,
      globalScreenshot,
      annotatedOverlayScreenshot,
    };

    const { gogglesToken } = await browser.storage.local.get(['gogglesToken']);
    if (!gogglesToken) {
      return { success: false, error: 'Server token not configured' };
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
        throw new Error('Invalid token. Copy the current token from the server console and paste it into the Goggles sidebar.');
      }
      throw new Error(`Server error ${response.status}: ${errorText}`);
    }

    return { success: true };
  } catch (error) {
    console.error('[Goggles] Failed to send annotations:', error);
    return { success: false, error: error.message };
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
        throw new Error('Invalid token. Copy the current token from the server console and paste it into the Goggles sidebar.');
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

browser.tabs.onRemoved.addListener((tabId) => {
  ACTIVE_SESSIONS.delete(tabId);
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
