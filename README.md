# Goggles

[![CI](https://github.com/hsutaiyu/goggles/actions/workflows/ci.yml/badge.svg)](https://github.com/hsutaiyu/goggles/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Goggles is a Firefox and Zen browser extension paired with a local Node companion server that lets you point directly at live DOM elements and send structured feedback, computed CSS, and cropped screenshots straight to CLI coding agents. Instead of describing where a misaligned button sits in a terminal window, you drop numbered pins on the rendered page and let the agent inspect the exact pixels and selectors.

![Goggles project mode with numbered pins and floating dark panel](docs/assets/demo-project-mode.png)

## Why I built it

Frontend iteration with coding agents breaks down at the translation boundary between browser and terminal. You spot a spacing defect in the viewport, open DevTools to hunt down its selector, copy computed rules by hand, crop a screenshot, and write a paragraph explaining which card you meant.

Goggles collapses that loop into a single visual pass. Click elements on the page to pin them, tag each note by category, and click **send**. Simply put, Goggles packages everything an agent needs to locate and fix a visual issue, then hands that bundle to Claude Code, Codex, Kimi Code, a custom CLI, or saves a clean `prompt.md` on disk if you run no CLI at all.

## How it works

```text
Live webpage (Firefox / Zen)
  │  Shadow DOM panel + numbered pins + CSS/XPath/DOM path + computed styles
  ▼
Background script (extension/background.js)
  │  Captures clean full-page PNG + annotated pin-overlay PNG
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

## Two workflows

Switch modes at the top of the floating panel:

- **Project mode:** Drop pins categorized as `style`, `content`, `layout`, `interaction`, or `other`, point Goggles at your local project directory, and click **send**. The server scopes the generated prompt to your project folder and runs the configured coding agent with file-edit access.
- **Ask mode:** Drop pins without categories or a project path, write questions about anything on your screen, and click **ask**. The agent runs in read-only mode (`--permission-mode plan` on Claude Code, `-s read-only` on Codex) and returns its answer inside **agent says** without modifying files.

![Goggles ask mode returning an inline explanation inside the panel](docs/assets/demo-ask-mode.png)

## Supported coding agents

Set `GOGGLES_AGENT` in `server/.env` (or leave it on `auto`, which detects `claude`, `codex`, or `kimi` on `PATH` and falls back to `prompt-only` when none is installed):

| `GOGGLES_AGENT` | CLI invoked | Project mode flags | Ask mode behavior |
| --- | --- | --- | --- |
| `auto` *(default)* | First found of `claude`, `codex`, `kimi`, else `prompt-only` | Matches detected runner | Matches detected runner |
| `claude` | `claude -p` | `--permission-mode acceptEdits --output-format json --add-dir <session>` | `--permission-mode plan` (read-only) |
| `codex` | `codex exec` | `-C <workDir> -s workspace-write --add-dir <session>` | `-s read-only` |
| `kimi` | `kimi -p` | `--output-format stream-json --add-dir <session>` | Conversational prompt, no project dir |
| `custom` | `GOGGLES_AGENT_CMD` | Interpolates `{prompt_file}`, `{session_dir}`, `{work_dir}`, `{mode}` | Same placeholders plus `GOGGLES_MODE=ask` env var |
| `prompt-only` | None | Saves screenshots + `prompt.md`, returns file paths | Saves screenshots + `prompt.md`, previews prompt in panel |

<details>
<summary>Inspect an example generated <code>prompt.md</code> bundle</summary>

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

## Two-minute quickstart

### Prerequisites

- Node.js 20 or later
- Firefox or Zen Browser
- Optional: `claude`, `codex`, or `kimi` CLI on `PATH` (Goggles runs in `prompt-only` mode automatically if none is installed)

### 1. Install and start the local server

```bash
git clone https://github.com/hsutaiyu/goggles.git
cd goggles
npm install
npm run dev
```

The server binds to `http://127.0.0.1:8766`, prints the active agent runner, and prints a fresh 256-bit bearer token. To customize the port, agent runner, or fixed token, copy `server/.env.example` to `server/.env`.

### 2. Load the extension in Firefox or Zen

1. Open `about:debugging` in Firefox or Zen.
2. Select **This Firefox → Load Temporary Add-on**.
3. Choose `extension/manifest.json`.

### 3. Connect and drop your first pin

1. Open any webpage and press **`Alt+Shift+G`** (or click the Goggles toolbar icon).
2. Paste the bearer token from the server console and click **→**. The header pill flips from `napping` to `online · <agent>`.
3. If you changed `GOGGLES_PORT`, enter your local URL (for example `http://127.0.0.1:9000`) in the server URL field.
4. Click **start tagging**, click any element to drop a pin and write a note, press `Esc` when finished, and click **send** (or switch to **ask**).

Click **×** in the panel header to tear down the panel, floating button, and overlays cleanly from the page.

## Scripts

```bash
npm run dev        # Start the companion server with hot reload (127.0.0.1:8766)
npm run check      # Run ESLint (server + extension), tsc --noEmit, and all unit tests
npm run test       # Run Node test suites for server and WebExtension JSDOM tests
npm run build      # Compile TypeScript server to server/dist/
```

## Security and privacy model

- **Loopback only:** The Express server listens strictly on `127.0.0.1`.
- **Zero page-context CORS exposure:** All `/api/health`, `/api/pick-directory`, and `/api/annotate` calls run from the privileged extension background script rather than injected webpage scripts, so malicious websites cannot probe or read your local Goggles server.
- **Constant-time bearer auth:** Every mutation route validates a 256-bit bearer token using `crypto.timingSafeEqual`.
- **Local storage only:** Full-page screenshots, cropped element zones, and prompts stay inside `.atc/sessions/<id>/` on your machine. Add `.atc/` to your project’s `.gitignore`.

## Limitations

- **Temporary add-on loading:** Goggles is not published to `addons.mozilla.org`, so standard Firefox and Zen reload it via `about:debugging` after a browser restart (a fixed Gecko ID in `manifest.json` preserves your saved token, folder, and custom port across reloads).
- **DOM boundaries:** Cross-origin iframes and closed Shadow DOM trees cannot be inspected by content scripts.
- **Single-turn dispatch:** Each click of **send** or **ask** dispatches one self-contained prompt bundle rather than maintaining a multi-turn terminal chat.

## License

[MIT](LICENSE)
