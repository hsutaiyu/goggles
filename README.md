<div align="center">
  <img alt="Goggles: Chrome, Firefox, and Zen" src="docs/assets/header.png" width="568" height="98">

  <p>
    <a href="https://github.com/hsutaiyu/goggles/actions/workflows/ci.yml"><img src="https://github.com/hsutaiyu/goggles/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT"></a>
  </p>

  <p>
    <a href="#quick-start">Quick Start</a> ·
    <a href="AGENTS.md">Agent Brief</a> ·
    <a href="#customizing-goggles">Supported Agents</a> ·
    <a href="#security-and-limitations">Security</a>
  </p>
</div>

---

Goggles is a cross-browser Manifest V3 extension (Chrome, Arc, Brave, Edge, Firefox, and Zen) paired with a local server that lets you point at live DOM elements and send selectors, computed CSS, and cropped screenshots straight to your coding agent. Drop numbered pins on any page, add short notes, and let the agent inspect the exact pixels without switching back to a terminal.

![Goggles project mode on a Meridian landing page with numbered pins, an open note card, and the floating panel](docs/assets/demo-project-mode.png)

## Under the hood

- **Cross-browser Manifest V3 extension (`extension/`):** Works natively on Chromium (`service_worker`) and Gecko (`background.scripts`) from one manifest, renders a Shadow DOM panel on the page, and routes all local HTTP requests through `background.js` so webpages cannot probe your local server.
- **Local Node/TypeScript companion server (`server/`):** Listens strictly on `127.0.0.1:8766`, validates a 256-bit bearer token with `crypto.timingSafeEqual`, and crops padded element screenshots (`+40px` / `+25%` margin) via `sharp`.
- **Self-contained session bundles:** Writes full-page PNGs, annotated pin overlays, cropped element zones, selectors, XPath, DOM paths, and computed styles to `.atc/sessions/<id>/prompt.md`.
- **Pluggable agent runner (`server/src/agent-runner.ts`):** Auto-detects `claude`, `codex`, or `kimi` on `PATH`, runs any custom CLI command, or falls back to `prompt-only` when no CLI is installed.

## Features

| Feature | Why it helps |
| --- | --- |
| **Zero DevTools hunting** | Packages clean full-page PNGs, numbered pin overlays, zoomed element crops, CSS selectors, XPath, and computed styles in one click. |
| **Two built-in workflows** | Switch between **Project mode** (repo edits) and **Ask mode** (read-only on-page Q&A) from the top of the panel. |
| **Multi-CLI and zero-CLI support** | Runs with Claude Code, Codex, Kimi Code, custom CLI templates, or `prompt-only` bundle export when no agent CLI is installed. |
| **Local-only security** | Stays strictly on `127.0.0.1` with constant-time token auth, zero external uploads, and preserved settings across browser sessions. |

### Project mode vs. Ask mode

| Mode | Use it for | Agent permissions | Output |
| --- | --- | --- | --- |
| **Project mode** | UI fixes, copy edits, spacing tweaks, and layout changes in a local repo | File-edit access scoped to your chosen project directory | Edits applied directly to your codebase + saved `.atc/` session |
| **Ask mode** | Explaining unfamiliar UI, specs, diagrams, or copy on any webpage | Read-only (`plan` / `read-only` flags); never edits files | Inline answer rendered inside **agent says** in the browser panel |

![Live tagging mode highlighting the Rolling Epoch Lifecycle section with its floating selector tag](docs/assets/demo-hover-highlight.png)

## Quick start

You never need to install packages or configure `.env` files by hand. Let your coding agent set up the local server, then load the extension once in your browser.

Paste this into **Claude Code**, **Codex**, **Antigravity**, **Hermes**, **Cursor**, or your preferred agent harness:

```text
Clone https://github.com/hsutaiyu/goggles and follow AGENTS.md to set up Goggles for me.
```

Your agent reads [AGENTS.md](AGENTS.md) and handles the setup with you:

1. Verifies Node.js 20+, installs dependencies, runs the check suite, detects your installed coding CLI (`claude`, `codex`, `kimi`, or `prompt-only`), writes `server/.env` with a fixed 256-bit bearer token, and starts the server on `127.0.0.1:8766`.
2. Gives you your bearer token and the exact path to load the extension:
   - **Chrome / Arc / Brave / Edge:** `chrome://extensions` → enable **Developer mode** → **Load unpacked** → select `extension/` *(persists across restarts)*.
   - **Firefox / Zen:** `about:debugging` → **This Firefox** → **Load Temporary Add-on** → select `extension/manifest.json`.
3. Press **`Alt+Shift+G`** on any webpage, paste the token once, and start pinning.

<details>
<summary>Install and run the companion server manually without an agent</summary>

Requires Node.js 20+ and Chrome, Arc, Brave, Edge, Firefox, or Zen Browser:

```bash
git clone https://github.com/hsutaiyu/goggles.git
cd goggles
npm install
npm run dev
```

Copy the printed bearer token from the terminal, load `extension/` in Chrome (`chrome://extensions` → **Load unpacked**) or `extension/manifest.json` in Firefox/Zen (`about:debugging` → **Load Temporary Add-on**), press **`Alt+Shift+G`** on any page, and paste the token into the panel.

</details>

## Why I built it this way

Frontend iteration with coding agents used to break down at the boundary between browser and terminal. You would spot a spacing defect in the viewport, open DevTools to hunt down its selector, copy computed rules by hand, crop a screenshot, and write a paragraph explaining which card you meant.

I originally built Goggles in June 2026 for Firefox and Zen, primarily to pair with Kimi Code CLI, when CLI agents like Claude Code and Codex had no native way to see a live browser element you pointed at and before Hermes added its floating desktop HUD mode. Native tooling has moved quickly since then: Claude Code now ships the Claude in Chrome extension (`claude --chrome`), Hermes has a screen-observing HUD overlay, and OpenAI’s Skydive streams continuous desktop video and audio for real-time steering.

I have since added Chrome support through unified Manifest V3 alongside multi-CLI detection so it runs across Chrome, Firefox, and Zen with whichever local agent you use. Even with native options around, I still like having a lightweight, browser- and model-agnostic pin-and-prompt bridge; I built it for myself and had a lot of fun building and using it with CLI agents.

![Goggles ask mode returning an inline explanation of Meridian’s state expiry directly inside the panel](docs/assets/demo-ask-mode.png)

## Customizing Goggles

Tell your agent whenever you want to switch coding runners, move to another port, rotate the bearer token, or point sessions at another directory; it updates `server/.env` and restarts the companion server for you.

Supported `GOGGLES_AGENT` runners (`auto` picks the first installed CLI and falls back to `prompt-only`):

| Runner | CLI invoked | Project mode | Ask mode |
| --- | --- | --- | --- |
| `auto` *(default)* | First found of `claude`, `codex`, `kimi`, else `prompt-only` | Matches detected runner | Matches detected runner |
| `claude` | `claude -p` | `--permission-mode acceptEdits --output-format json --add-dir <session>` | `--permission-mode plan` (read-only) |
| `codex` | `codex exec` | `-C <workDir> -s workspace-write --add-dir <session>` | `-s read-only` |
| `kimi` | `kimi -p` | `--output-format stream-json --add-dir <session>` | Conversational prompt, no project dir |
| `custom` | `GOGGLES_AGENT_CMD` | Interpolates `{prompt_file}`, `{session_dir}`, `{work_dir}`, `{mode}` | Same placeholders plus `GOGGLES_MODE=ask` |
| `prompt-only` | None | Saves screenshots and `prompt.md`, returns file paths | Saves screenshots and `prompt.md`, previews in panel |

## Security and limitations

- **Localhost only:** The server binds strictly to `127.0.0.1` with constant-time 256-bit bearer auth, and all session artifacts stay inside `.atc/sessions/<id>/` on disk (add `.atc/` to your project’s `.gitignore`).
- **Unpacked extension loading:** Chrome, Arc, Brave, and Edge keep unpacked extensions installed across restarts. Because Goggles is not published on `addons.mozilla.org`, standard Firefox and Zen reload `extension/manifest.json` via `about:debugging` after a browser restart (a fixed Gecko ID preserves your saved token, folder, and port).
- **DOM boundaries:** Cross-origin iframes and closed Shadow DOM trees cannot be inspected by content scripts.
- **Single-turn dispatch:** Each **send** or **ask** click dispatches one self-contained prompt bundle.

<details>
<summary>How a request flows from browser to agent</summary>

```text
Live webpage (Chrome / Arc / Brave / Edge / Firefox / Zen)
  │  Shadow DOM panel + numbered pins + CSS/XPath/DOM path + computed styles
  ▼
Background worker (extension/background.js)
  │  Captures clean viewport PNG + annotated pin-overlay PNG
  │  Sends authenticated POST to 127.0.0.1:8766 (no page-context CORS needed)
  ▼
Local companion server (server/src/server.ts)
  │  Validates 256-bit bearer token (timingSafeEqual)
  │  Uses sharp to crop buffered element zones (+40px / +25% margin)
  │  Writes .atc/sessions/<id>/prompt.md + screenshots
  ▼
Agent runner (server/src/agent-runner.ts)
  ├─ project mode  → Claude Code / Codex / Kimi / Custom edits your repo
  ├─ ask mode      → Read-only Q&A returned straight into the browser panel
  └─ prompt-only   → Zero-CLI fallback returning prompt.md path and preview
```

</details>

<details>
<summary>Example generated <code>prompt.md</code> bundle</summary>

```markdown
# What I'm looking at: Checkout — Acme App

**Page URL**: http://localhost:3000/checkout
**Viewport**: 1440x900

## Global Context
- Full-page screenshot: /path/to/.atc/sessions/m5x1-a9f2/global.png
- Annotated overlay: /path/to/.atc/sessions/m5x1-a9f2/overlay.png

## Annotation: BUTTON — button.pay-cta

**Comment**: Align baseline with the price total and tighten padding to 10px 18px.
**Type**: style

**Element Details**:
- Selector: `button.pay-cta`
- XPath: `//*[@id="checkout-card"]/div[3]/button`
- DOM Path: `main > section#checkout-card > div.actions > button.pay-cta`

**Reference Screenshot**: /path/to/.atc/sessions/m5x1-a9f2/zone-1.png
```

</details>

<details>
<summary>Developer scripts</summary>

```bash
npm run dev        # Start the companion server with hot reload (127.0.0.1:8766)
npm run check      # Run ESLint (server + extension), tsc --noEmit, and all unit tests
npm run test       # Run Node test suites for server and WebExtension JSDOM tests
npm run build      # Compile TypeScript server to server/dist/
```

</details>

## License

[MIT](LICENSE)
