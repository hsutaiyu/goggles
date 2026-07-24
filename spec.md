# Goggles Specification

> **Purpose**: A personal-use Firefox/Zen browser extension that lets you visually annotate any webpage, then sends structured, context-rich feedback to Kimi Code CLI.

---

## 1. Product Overview

**Name**: `Goggles`  
**Type**: Firefox WebExtension + Local Node.js Companion Server  
**Goal**: Open any webpage, click elements to drop numbered pins with comments, and send a consolidated prompt — including selectors, computed styles, and screenshots — directly to Kimi Code CLI.

### Core Philosophy

- **Zero friction**: Annotate on the real rendered page in the real browser.
- **Element-level precision**: Every comment is bound to a specific DOM node with multiple fallback identifiers.
- **Agent-native output**: The generated prompt is optimized for Kimi Code CLI's context window.
- **Personal use**: Built for one user and their coding agent; not intended for public distribution.

---

## 2. System Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                    FIREFOX / ZEN BROWSER                    │
│  ┌──────────────────────────────────────────────────────┐   │
│  │  Web Page (localhost, file://, production, etc.)      │   │
│  │  + Injected Annotation Overlay (DOM + SVG layer)      │   │
│  └──────────────────────────────────────────────────────┘   │
│                          │                                  │
│  ┌──────────────────────────────────────────────────────┐   │
│  │  Browser Extension (WebExtension)                      │   │
│  │  • Content Script: overlay, element picker, pins       │   │
│  │  • Background Script: tab state, screenshot API        │   │
│  │  • Sidebar: controls, pin list, session status         │   │
│  └──────────────────────────────────────────────────────┘   │
└──────────────────────────┬──────────────────────────────────┘
                           │ HTTPS POST to localhost:8765
                           │ Authorization: Bearer ***
                           ▼
┌─────────────────────────────────────────────────────────────┐
│              LOCAL COMPANION SERVER (Node.js)               │
│  • Receives annotation payloads from extension              │
│  • Crops and saves zoned screenshots                        │
│  • Generates consolidated markdown prompt                   │
│  • Runs Kimi Code CLI with the prompt and screenshots       │
│  • Returns the CLI output to the extension                 │
└─────────────────────────────────────────────────────────────┘
```

---

## 3. Component 1: Browser Extension

### 3.1 Manifest & Compatibility

Goggles is a **Firefox-compatible WebExtension**. Manifest version V2.

**Required Permissions**:

- `activeTab` — interact with current page
- `tabs` — access tab URLs and capture screenshots
- `storage` — persist settings and active session state
- `<all_urls>` — annotate any page, including localhost and file://
- `contextMenus` — right-click to annotate element

**Host Permissions**:

- `*://localhost/*`
- `*://127.0.0.1/*`
- `<all_urls>`

### 3.2 Content Script: Annotation Overlay

**File**: `extension/content.js` (plain JavaScript)

**Responsibilities**:

1. Inject a transparent, full-page overlay with `pointer-events: none` by default.
2. When annotation mode is active, enable `pointer-events: auto` on the overlay.
3. Implement an **element picker**:
   - Hover highlights the target element with a bounding box (2px solid `#3b82f6`, semi-transparent fill).
   - Show a small tag bubble near the cursor (e.g., `button.cta`).
   - Click "pins" the element and opens a floating comment input.
4. Render existing pins as small numbered dots on the page. Clicking a dot opens its comment for editing.
5. Pins are **element-anchored**: recalculate position on scroll and resize.

**Element Capture on Pin**:

```javascript
{
  "selector": ".hero > button.cta",
  "xpath": "/html/body/div[1]/button",
  "tagName": "BUTTON",
  "textContent": "Get Started",
  "attributes": { "class": "cta", "id": "start" },
  "computedStyles": {
    "color": "rgb(255, 255, 255)",
    "background-color": "rgb(59, 130, 246)",
    "font-size": "16px",
    "padding": "12px 24px"
  },
  "boundingBox": { "x": 120, "y": 340, "width": 140, "height": 48 },
  "domPath": ["body", "div.hero", "button.cta"]
}
```

**Selector Strategy**:

- Prefer: `id` > `data-testid` > stable class combination > nth-child path
- If CSS Modules or hashed classes are detected, capture the full class string and flag it as unstable.
- Always store XPath, DOM path, text content, and bounding box as fallbacks.

**Scope Limits**:

- Top-level document only.
- Cross-origin iframes and closed Shadow DOM are documented limitations.

### 3.3 Background Script

**File**: `extension/background.js` (plain JavaScript)

**Responsibilities**:

1. Listen for messages from content script.
2. Use Firefox's `browser.tabs.captureTab()` to capture the full visible tab as PNG.
3. Manage one active annotation session per tab in `browser.storage.local` keyed by `tabId`.
4. POST annotation payloads to `http://127.0.0.1:8765/api/annotate` with bearer token auth.
5. Wait for the server to finish running Kimi Code CLI and return the result to the content script.

### 3.4 Sidebar UI

**Files**: `extension/content.js` (injected shadow DOM panel)

The panel is the sole control surface.

**UI Elements**:

- **Annotation Mode Toggle** — shows whether the overlay is active.
- **Pin List** — scrollable list of pins for the current tab. Each item shows:
  - Pin number + element tag/selector preview
  - Comment text
  - Comment type dropdown
  - Delete button
- **Settings**:
  - Server token input
  - Project directory input + folder picker
- **Global Controls**:
  - **send** button
  - Send status indicator
- **Privacy notice**: "screenshots stay on your computer, but avoid sensitive pages, 'kay?"

**Theme**: Always dark.

### 3.5 Toolbar Icon

Clicking the extension icon toggles the panel on the active tab.

### 3.6 Keyboard Shortcut

`Cmd+Shift+I` (macOS) / `Ctrl+Shift+I` (Linux/Windows) opens the panel and activates annotation mode.

---

## 4. Component 2: Local Companion Server

### 4.1 Purpose

A lightweight Node.js server that:

- Receives annotation data from the extension
- Generates the consolidated prompt
- Crops and saves zoned screenshots
- Runs Kimi Code CLI directly with the prompt and images
- Returns the CLI output to the extension

### 4.2 Tech Stack

- **Runtime**: Node.js 20+
- **Language**: TypeScript (compiled to JS)
- **HTTP**: `express`
- **Image processing**: `sharp`
- **Testing**: Node.js built-in `node:test`

### 4.3 Configuration

**Environment variables**:

- `GOGGLES_PORT` — server port (default: `8765`)
- `GOGGLES_WORKSPACE` — output directory (default: `./.atc/`)
- `GOGGLES_AUTH_TOKEN` — fixed bearer token (default: random on startup)

**Auth token**:

- Generated on server startup unless `GOGGLES_AUTH_TOKEN` is set.
- Printed to the server console.
- Extension stores the token and sends it in the `Authorization: Bearer *** header.

### 4.4 HTTP Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/health` | GET | Server status. Extension uses this for connection indicator. |
| `/api/annotate` | POST | Receives full annotation payload, generates prompt, saves screenshots, runs Kimi Code CLI, returns output. |
| `/api/pick-directory` | POST | Opens a macOS folder picker and returns the selected path. |

**Extension Payload**:

```json
{
  "sessionId": "uuid-v4",
  "timestamp": "2026-06-21T19:08:00Z",
  "pageUrl": "http://localhost:3000/dashboard",
  "pageTitle": "Dashboard",
  "viewport": { "width": 1920, "height": 1080 },
  "userAgent": "...",
  "annotations": [
    {
      "id": "pin-1",
      "comment": "Increase padding to 16px",
      "type": "style",
      "element": { /* element capture object */ },
      "screenshotFile": "pin-1-zone.png",
      "position": { "x": 120, "y": 340 }
    }
  ],
  "workDir": "/path/to/project",
  "globalScreenshot": "base64...",
  "annotatedOverlayScreenshot": "base64..."
}
```

**Response**:

```json
{
  "sessionId": "uuid-v4",
  "status": "done",
  "exitCode": 0,
  "output": "Kimi Code CLI output...",
  "path": "/path/to/.atc/sessions/uuid-v4"
}
```

### 4.5 Screenshot Processing

- The extension sends the **full visible tab screenshot** as base64 PNG.
- The server crops zoned screenshots using `sharp`.
- Crop region for each element: bounding box expanded by `max(40px, 25% of width/height)` on each side, clamped to image bounds.
- All images are saved as PNG.

### 4.6 Prompt Generation

The server transforms the payload into a consolidated markdown prompt.

```markdown
# What I'm looking at: {{pageTitle}}

**Page URL**: {{pageUrl}}
**Viewport**: {{viewport.width}}x{{viewport.height}}
**Date**: {{timestamp}}

---

## Global Context

- Full-page screenshot: full-page.png
- Annotated overlay: page-with-pins.png

---

## Annotation: {{element.tagName}} — {{element.selector}}

**Comment**: {{comment}}
**Type**: {{type}}

**Element Details**:
- Selector: `{{element.selector}}`
- XPath: `{{element.xpath}}`
- Text Content: "{{element.textContent}}"
- DOM Path: `{{element.domPath}}`

**Current Computed Styles**:
{{computedStylesMarkdown}}

**Reference Screenshot**: {{screenshotFile}}

---

## Your move

Here's what I noticed on the page. Each note has a screenshot and element details. Make the changes I asked for, or answer my question. If a selector looks ambiguous, use the text, DOM path, XPath, or screenshot to pin down the right element.
```

**Computed Styles Formatting**:
Render as a markdown table. Only include values that differ from browser defaults.

---

## 5. Annotation Data Model

```typescript
interface AnnotationSession {
  sessionId: string;
  timestamp: string;
  pageUrl: string;
  pageTitle: string;
  viewport: { width: number; height: number };
  userAgent: string;
  annotations: Annotation[];
  workDir?: string;
  globalScreenshot?: string;        // base64 on send
  annotatedOverlayScreenshot?: string;
}

interface Annotation {
  id: string;                       // "pin-1", "pin-2", ...
  comment: string;                  // plain text
  type: "style" | "content" | "layout" | "interaction" | "other";
  element: ElementContext;
  screenshotFile?: string;          // zoned screenshot filename
  position: { x: number; y: number }; // original click point relative to element
}

interface ElementContext {
  selector: string;                 // best-effort unique CSS selector
  xpath: string;                    // full XPath
  tagName: string;
  textContent: string;
  attributes: Record<string, string>;
  computedStyles: Record<string, string>;
  boundingBox: { x: number; y: number; width: number; height: number };
  domPath: string[];
}
```

---

## 6. User Flow

1. Open a page in Firefox/Zen.
2. Press `Cmd+Shift+I` or click the Goggles icon.
3. The panel opens and annotation mode activates.
4. Hover over elements to see the tag bubble and highlight.
5. Click an element to drop a pin. A floating comment input appears.
6. Type a plain-text comment and select a type from the dropdown.
7. Save the pin. It appears in the panel list.
8. Repeat for all desired elements.
9. Click **send**:
   - Extension captures element data + full-page screenshot.
   - Payload is POSTed to `127.0.0.1:8765/api/annotate`.
   - Server generates prompt, crops zone screenshots, and runs Kimi Code CLI.
   - Server returns the CLI output to the extension.
10. Kimi Code CLI applies the requested changes.

---

## 7. Firefox / Zen Specifics

### 7.1 WebExtension API

- Use `browser.*` promise-based APIs.
- Firefox-compatible; avoid Chrome-only APIs.

### 7.2 Screenshot API

- Use `browser.tabs.captureTab(tabId, { format: "png" })`.
- Full tab capture only; server handles cropping.

### 7.3 Theme

- Panel is always dark regardless of system preference.

---

## 8. Security & Privacy

- **Local-only by default**: All data stays on `localhost`.
- **Auth**: Bearer token required for all extension-to-server requests.
- **Bind address**: `127.0.0.1` only.
- **Sanitize inputs**: Never execute captured page content as code.
- **Sensitive data warning**: Warn users that screenshots may contain private info.
- **Git hygiene**: Add `.atc/` to `.gitignore` in any project workspace.

---

## 9. Tech Stack Summary

| Layer | Technology | Rationale |
|-------|------------|-----------|
| Browser Extension | Plain JavaScript + WebExtension API | No build step, fast iteration |
| Overlay UI | Plain DOM | Lightweight injection |
| Local Server | Node.js 20+ + TypeScript + Express | Fast CLI invocation |
| Image Processing | `sharp` | Fast PNG cropping |
| Prompt Format | Markdown | Native to Kimi Code CLI |
| Communication | HTTP localhost | Simple extension path |
| Testing | `node:test` | Built-in, no extra dependencies |

---

## 10. File Structure

```
goggles/
├── extension/                          # Firefox WebExtension
│   ├── manifest.json
│   ├── background.js
│   ├── content.js
│   ├── eslint.config.js
│   ├── icons/
│   │   ├── icon-16.png
│   │   ├── icon-48.png
│   │   └── icon-128.png
│   └── lib/
│       └── selector-generator.js
├── server/                             # Local Companion Server
│   ├── package.json
│   ├── tsconfig.json
│   ├── tsconfig.eslint.json
│   ├── eslint.config.js
│   ├── src/
│   │   ├── server.ts                   # Express entry point + Kimi runner
│   │   ├── prompt-generator.ts
│   │   ├── screenshot-processor.ts
│   │   ├── config.ts
│   │   ├── auth.ts
│   │   └── types.ts
│   └── tests/
│       ├── prompt-generator.test.ts
│       └── screenshot-processor.test.ts
├── .gitignore
├── README.md
└── spec.md                             # this file
```

---

## 11. Developer Quick-Start

```bash
# 1. Start the local server
cd server
npm install
npm run dev        # Starts on http://127.0.0.1:8765

# 2. Copy the auth token printed to the console

# 3. Load extension in Zen/Firefox
#    - Open about:debugging
#    - Click "This Firefox" → "Load Temporary Add-on"
#    - Select extension/manifest.json
#    - Paste the server token into extension settings

# 4. Open any page, press Cmd+Shift+I, annotate, click send
```

---

*End of Specification*
