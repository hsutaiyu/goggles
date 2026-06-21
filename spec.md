# Goggles Specification

> **Purpose**: A personal-use Firefox/Zen browser extension that lets you visually annotate any webpage, then sends structured, context-rich feedback to Kimi Code CLI via MCP.

---

## 1. Product Overview

**Name**: `Goggles`  
**Type**: Firefox WebExtension + Local Node.js Companion Server  
**Goal**: Open any webpage, click elements to drop numbered pins with comments, and send a consolidated prompt — including selectors, computed styles, and screenshots — directly to Kimi Code CLI.

### Core Philosophy
- **Zero friction**: Annotate on the real rendered page in the real browser.
- **Element-level precision**: Every comment is bound to a specific DOM node with multiple fallback identifiers.
- **Agent-native output**: The generated prompt is optimized for Kimi Code CLI's context window and MCP interface.
- **Personal use**: Built for one user and their coding agent; not intended for public distribution.

---

## 2. System Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                    FIREFOX / ZEN BROWSER                    │
│  ┌──────────────────────────────────────────────────────┐   │
│  │  Web Page (localhost, file://, production, etc.)      │   │
│  │  + Injected Annotation Overlay (DOM + SVG layer)     │   │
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
                           │ Authorization: Bearer <token>
                           ▼
┌─────────────────────────────────────────────────────────────┐
│              LOCAL COMPANION SERVER (Node.js)               │
│  • Receives annotation payloads from extension              │
│  • Crops and saves zoned screenshots                        │
│  • Generates consolidated markdown prompt                   │
│  • Saves latest session metadata to `.atc/latest.json`      │
│  • Stdio MCP server reads latest session for Kimi CLI       │
│  • Deletes session data after Kimi consumes it              │
└──────────────────────────┬──────────────────────────────────┘
                           │ MCP (Model Context Protocol)
                           ▼
┌─────────────────────────────────────────────────────────────┐
│                    KIMI CODE CLI                            │
│  • Launches stdio MCP server on demand                      │
│  • Receives structured context via `get_latest_annotations` │
│  • Applies code edits based on element-specific feedback    │
└─────────────────────────────────────────────────────────────┘
```

---

## 3. Component 1: Browser Extension

### 3.1 Manifest & Compatibility

Goggles is a **Firefox-compatible WebExtension**. It is developed and tested in Zen Browser but avoids Zen-only APIs.

**Manifest version**: V2 (safer for Zen; can migrate to V3 later if needed).

**Required Permissions**:
- `activeTab` — interact with current page
- `tabs` — access tab URLs and capture screenshots
- `storage` — persist settings and active session state
- `<all_urls>` — annotate any page, including localhost and file://
- `contextMenus` — right-click to annotate element
- `sidebarAction` — persistent sidebar UI
- `devtools` — optional access for enhanced source-map resolution

**Host Permissions**:
- `*://localhost/*`
- `*://127.0.0.1/*`
- `<all_urls>`

### 3.2 Content Script: Annotation Overlay

**File**: `extension/content.js` (plain JavaScript)

**Responsibilities**:
1. Inject a transparent, full-page overlay (`<div id="goggles-overlay">`) with `pointer-events: none` by default.
2. When annotation mode is active, enable `pointer-events: auto` on the overlay.
3. Implement an **element picker**:
   - Hover highlights the target element with a bounding box (2px solid `#3b82f6`, semi-transparent fill).
   - Show a small tag bubble near the cursor (e.g., `button.cta`) so the user knows which element is targeted.
   - Click "pins" the element and opens a floating comment input.
4. Render existing pins as small numbered dots on the page. Clicking a dot opens its comment for editing.
5. Pins are **element-anchored**: recalculate position on scroll and resize.
6. Draw leader lines (SVG) from pin to comment card if needed.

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
    "backgroundColor": "rgb(59, 130, 246)",
    "fontSize": "16px",
    "padding": "12px 24px"
  },
  "boundingBox": { "x": 120, "y": 340, "width": 140, "height": 48 },
  "viewport": { "width": 1920, "height": 1080 },
  "sourceMap": null,
  "domPath": ["body", "div.hero", "button.cta"]
}
```

**Selector Strategy**:
- Prefer: `id` > `data-testid` > stable class combination > nth-child path
- If CSS Modules or hashed classes are detected, capture the full class string and flag it as unstable.
- Always store XPath, DOM path, text content, and bounding box as fallbacks.

**Scope Limits**:
- MVP supports the top-level document, same-origin iframes, and open Shadow DOM.
- Cross-origin iframes and closed Shadow DOM are documented limitations.

### 3.3 Background Script

**File**: `extension/background.js` (plain JavaScript)

**Responsibilities**:
1. Listen for messages from content script and sidebar.
2. Use Firefox's `browser.tabs.captureTab()` to capture the full visible tab as PNG.
3. Manage one active annotation session per tab in `browser.storage.local` keyed by `tabId`.
4. POST annotation payloads to `http://127.0.0.1:8765/api/annotate` with bearer token auth.
5. Open the sidebar via `browser.sidebarAction.open()` when triggered by shortcut or toolbar icon.

### 3.4 Sidebar UI

**Files**: `extension/sidebar.html`, `extension/sidebar.js`, `extension/sidebar.css`

The sidebar is the sole control surface.

**UI Elements**:
- **Annotation Mode Toggle** — shows whether the overlay is active.
- **Pin List** — scrollable list of pins for the current tab. Each item shows:
  - Pin number + element tag/selector preview
  - Comment text (editable inline)
  - Comment type dropdown: `style`, `content`, `layout`, `interaction`, `other`
  - Delete button
  - "Jump to element" button
- **Global Controls**:
  - "Send to Kimi Code" button
  - Server connection status indicator
  - Session info: page URL, viewport, pin count
- **Privacy notice**: "Screenshots are saved locally only. Avoid annotating sensitive pages."

**Theme**: Always dark. Use CSS variables for a dark-first palette.

### 3.5 Toolbar Icon

No separate toolbar popup. Clicking the extension icon opens the sidebar and activates annotation mode.

### 3.6 Keyboard Shortcut

`Cmd+Shift+G` (macOS) / `Ctrl+Shift+G` (Linux/Windows) opens the sidebar and toggles annotation mode.

---

## 4. Component 2: Local Companion Server

### 4.1 Purpose

A lightweight Node.js server that:
- Receives annotation data from the extension
- Generates the consolidated prompt
- Crops and saves zoned screenshots
- Exposes an MCP endpoint for Kimi Code CLI
- Deletes session data after Kimi consumes it

### 4.2 Tech Stack

- **Runtime**: Node.js 20+
- **Language**: TypeScript (compiled to JS)
- **HTTP**: `express`
- **MCP**: `@modelcontextprotocol/sdk`
- **Image processing**: `sharp`
- **Testing**: Node.js built-in `node:test`

### 4.3 Configuration

**Environment variables**:
- `GOGGLES_PORT` — server port (default: `8765`)
- `GOGGLES_WORKSPACE` — output directory (default: `./.atc/`)

**Auth token**:
- Generated on server startup.
- Printed to the server console.
- Extension stores the token and sends it in the `Authorization: Bearer <token>` header.

### 4.4 HTTP Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/health` | GET | Server status. Extension uses this for connection indicator. |
| `/api/annotate` | POST | Receives full annotation payload. Generates prompt, saves screenshots, registers session for MCP. |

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
  "globalScreenshot": "full-page.png",
  "annotatedOverlayScreenshot": "page-with-pins.png"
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
# Visual Feedback: {{pageTitle}}

**Page URL**: {{pageUrl}}
**Viewport**: {{viewport.width}}x{{viewport.height}}
**Date**: {{timestamp}}

---

## Global Context
- Full-page screenshot: {{globalScreenshot}}
- Annotated overlay: {{annotatedOverlayScreenshot}}

---

## Annotation 1: {{element.tagName}} — {{element.selector}}

**Comment**: {{comment}}
**Type**: {{type}}

**Element Details**:
- Selector: `{{element.selector}}`
- XPath: `{{element.xpath}}`
- Text Content: "{{element.textContent}}"
- DOM Path: `{{element.domPath}}`
- Source Map: {{element.sourceMap}}
- Current Computed Styles:
{{computedStylesMarkdown}}

**Reference Screenshot**: {{screenshotFile}}

---

## Annotation 2: ...

---

## Instructions for Kimi Code

Apply the above annotations to the codebase. Use the provided selectors and computed styles to locate the correct elements. If a selector is ambiguous, use the element text content, DOM path, XPath, and screenshot as reference. Make the minimal necessary changes to satisfy each comment. After editing, verify the changes render correctly.
```

**Computed Styles Formatting**:
Render as a markdown table. Only include values that differ from browser defaults.

### 4.7 MCP Server Implementation

The companion server provides a stdio-based MCP server for Kimi Code CLI.

**MCP Tools**:
- `get_latest_annotations` — Returns the most recent annotation session (prompt + `file://` screenshot URIs) and deletes the session folder after reading.
- `list_annotation_sessions` — Returns the latest session metadata (for debugging).

**MCP Resources**:
- Screenshots exposed as `file://` URIs.

**Kimi Code CLI Registration**:
```bash
kimi mcp add --transport stdio goggles -- bash -c "cd /path/to/goggles/server && node dist/mcp-stdio.js"
```

**Data Lifecycle**:
- After Kimi calls `get_latest_annotations`, the server deletes the session folder and clears `latest.json`.
- If Kimi never calls it, the session remains available until manually cleared.

### 4.8 HTTP MCP Mode

Not included in MVP. The stdio transport is used because it is more reliable with the current MCP SDK.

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
  globalScreenshot?: string;        // base64 on send, then file path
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
  sourceMap?: { file?: string; line?: number; column?: number; sourceMapUrl?: string };
}
```

---

## 6. User Flow

1. Open a page in Firefox/Zen.
2. Press `Cmd+Shift+G` or click the Goggles icon.
3. The sidebar opens and annotation mode activates.
4. Hover over elements to see the tag bubble and highlight.
5. Click an element to drop a pin. A floating comment input appears.
6. Type a plain-text comment and select a type from the dropdown.
7. Save the pin. It appears in the sidebar list.
8. Repeat for all desired elements.
9. Click "Send to Kimi Code":
   - Extension captures element data + full-page screenshot.
   - Payload is POSTed to `127.0.0.1:8765/api/annotate`.
   - Server generates prompt, crops zone screenshots, and registers the session.
   - Kimi Code CLI calls `get_latest_annotations` via MCP, receives prompt + images.
   - Server deletes the session folder after the MCP call.
10. Kimi Code CLI applies the requested changes.

---

## 7. Firefox / Zen Specifics

### 7.1 WebExtension API
- Use `browser.*` promise-based APIs.
- Firefox-compatible; avoid Chrome-only APIs.

### 7.2 Sidebar
- Use `browser.sidebarAction` for the persistent sidebar.
- Manifest entry:
  ```json
  "sidebar_action": {
    "default_panel": "sidebar.html",
    "default_title": "Goggles",
    "default_icon": "icons/icon-48.png"
  }
  ```

### 7.3 Screenshot API
- Use `browser.tabs.captureTab(tabId, { format: "png" })`.
- Full tab capture only; server handles cropping.

### 7.4 Content Security Policy
- No inline scripts. All JS in external files.

### 7.5 Theme
- Sidebar is always dark regardless of system preference.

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
| Overlay UI | Plain DOM + SVG | Lightweight injection |
| Local Server | Node.js 20+ + TypeScript + Express | Fast MCP integration |
| Image Processing | `sharp` | Fast PNG cropping |
| Prompt Format | Markdown | Native to Kimi Code CLI |
| Communication | HTTP localhost + stdio MCP | Simple extension path; reliable agent protocol |
| Testing | `node:test` | Built-in, no extra dependencies |

---

## 10. File Structure (MVP)

```
goggles/
├── extension/                          # Firefox WebExtension
│   ├── manifest.json
│   ├── background.js
│   ├── content.js
│   ├── sidebar.html
│   ├── sidebar.js
│   ├── sidebar.css
│   ├── icons/
│   │   ├── icon-16.png
│   │   ├── icon-48.png
│   │   └── icon-128.png
│   └── lib/
│       └── selector-generator.js
├── server/                             # Local Companion Server
│   ├── package.json
│   ├── tsconfig.json
│   ├── src/
│   │   ├── server.ts                   # Express + MCP entry point
│   │   ├── prompt-generator.ts
│   │   ├── screenshot-processor.ts
│   │   ├── mcp-server.ts
│   │   └── config.ts
│   └── tests/
│       ├── selector-generator.test.ts
│       ├── prompt-generator.test.ts
│       └── screenshot-processor.test.ts
├── .gitignore
├── README.md
└── spec.md                             # this file
```

---

## 11. MVP Scope vs. Future Enhancements

### MVP (Must Have)
- [ ] Element picker with hover highlight, tag bubble, and click-to-pin
- [ ] Floating plain-text comment input with type dropdown
- [ ] Sidebar listing all pins with edit/delete/jump
- [ ] Capture element selector, XPath, computed styles, bounding box, DOM path
- [ ] Capture full-page screenshot + zoned screenshots
- [ ] Generate consolidated markdown prompt
- [ ] HTTP POST to local server with bearer token auth
- [ ] MCP server endpoint for Kimi Code CLI
- [ ] Delete session data after MCP consumption
- [ ] Same-origin iframe and open Shadow DOM support
- [ ] Best-effort source map capture

### Future Enhancements
- [ ] Rich source-map resolution (exact file/line for each element)
- [ ] Cross-origin iframe support
- [ ] Closed Shadow DOM support
- [ ] Draggable pins
- [ ] Collaborative sessions
- [ ] GitHub PR integration
- [ ] Voice-to-text or AI-assisted comment refinement

---

## 12. Developer Quick-Start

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

# 4. Register MCP in Kimi Code CLI
kimi mcp add --transport stdio goggles -- bash -c "cd /path/to/goggles/server && node dist/mcp-stdio.js"

# 5. Open any page, press Cmd+Shift+G, annotate, click "Send to Kimi Code"
```

---

*End of Specification*
