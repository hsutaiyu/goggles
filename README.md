# Goggles

A personal-use Firefox/Zen browser extension for visually annotating webpages and sending structured feedback to Kimi Code CLI via MCP.

## What it does

1. Open any webpage in Firefox or Zen.
2. Press `Cmd+Shift+G` (macOS) or `Ctrl+Shift+G` (Linux/Windows) to open the Goggles sidebar.
3. Click elements on the page to drop numbered pins.
4. Add comments and choose a type (style, content, layout, interaction, other).
5. Click **Send** to capture element data + screenshots.
6. Kimi Code CLI pulls the annotation session via MCP and applies the requested changes.

## Project structure

```
goggles/
├── extension/      # Firefox WebExtension
├── server/         # Local Node.js companion server
├── spec.md         # Full specification
└── README.md       # This file
```

## Prerequisites

- [Node.js](https://nodejs.org/) 20 or later
- Firefox or Zen Browser
- Kimi Code CLI with MCP support

## Installation

### 1. Install dependencies

```bash
cd server
npm install
cd ..
npm install   # top-level dev dependencies (jsdom, eslint)
```

### 2. Configure the server (optional)

```bash
cd server
cp .env.example .env
# Edit .env to set GOGGLES_WORKSPACE, if desired.
# By default the server generates a random token on startup.
# Set GOGGLES_AUTH_TOKEN only if you prefer a fixed token.
```

### 3. Register the MCP server with Kimi Code CLI

```bash
kimi mcp add --transport stdio goggles -- bash -c "cd /absolute/path/to/goggles/server && node dist/mcp-stdio.js"
```

Using a fixed token makes re-registration unnecessary:

```bash
kimi mcp add --transport stdio goggles -- bash -c "cd /absolute/path/to/goggles/server && GOGGLES_AUTH_TOKEN=your-token node dist/mcp-stdio.js"
```

### 4. Load the extension in Firefox/Zen

1. Open `about:debugging` in Firefox/Zen.
2. Click **This Firefox** → **Load Temporary Add-on**.
3. Select `extension/manifest.json`.

## Usage

### Start the local server and watcher

```bash
npm run dev       # server + watcher, no hot reload (cleaner output)
npm run dev:yolo  # server + watcher in auto-approve mode
npm run dev:watch # server + watcher with hot reload
```

The server prints an auth token. Copy it.

If you only need the server, run `cd server && npm run dev` (hot reload) or `cd server && npx tsx src/server.ts` (no hot reload).

### Configure the extension

1. Open the Goggles sidebar (`Cmd+Shift+G` / `Ctrl+Shift+G`).
2. Paste the server token into **Server Token** and click **Save**.
3. The status should change to **Server connected**.

If you see **Invalid token**, the server generated a new random token after restarting. Copy the current token from the server console and paste it into the extension.

### Annotate and send

1. Click **Enter Annotation Mode**.
2. Hover over elements to see a highlight and tag bubble.
3. Click an element to drop a pin and add a comment.
4. Repeat for all elements you want to annotate.
5. Click **Send**.

The server saves the session and updates `.atc/latest.json`.

### Pull annotations into Kimi Code CLI (manual)

Ask Kimi to apply the annotations. Kimi calls `get_latest_annotations` via MCP, receives the prompt and screenshots, then edits your code. The session files stay on disk so Kimi can read them; use the **Clear local screenshots** button in the sidebar when you want to remove them.

### Zero-prompt automation (watch mode)

Run the watcher alongside the server so Kimi Code CLI automatically processes each batch of annotations as soon as you click **Send**:

```bash
npm run watch      # start a fresh Kimi session for each annotation batch
npm run watch:yolo # same, but auto-approve all tool calls and edits
```

The watcher polls `.atc/latest.json` and, for each new annotation batch, starts a fresh Kimi session with a generic prompt that triggers `get_latest_annotations`. The generated annotation prompt already contains your notes and screenshots, so Kimi infers the actions from them. Use `--session <uuid>` if you prefer to resume an existing Kimi session instead.

By default the watcher spawns Kimi in `--print` mode, which avoids the interactive TUI, disables the keyboard listener, and prevents spinner frames from flooding the terminal. The full Kimi output (including any large tool results such as base64 images) is written to `server/.atc/kimi-<goggles-session-id>.log`. The watcher console only shows start/completion/error messages. Use `--verbose` to mirror Kimi output to the console as well. If you really need the interactive TUI, run the watcher with `--interactive` (not recommended for background use). A 5-minute timeout is applied to each run; use `--timeout <ms>` to adjust.

## Scripts

### Top-level

```bash
npm run lint          # Lint server + extension
npm run test          # Run all tests
npm run dev           # Start server + watcher (no hot reload)
npm run dev:yolo      # Start server + watcher in auto-approve mode
npm run dev:watch     # Start server + watcher with hot reload
npm run watch         # Start the annotation watcher only
npm run watch:yolo    # Start the watcher in auto-approve mode
```

### Server

```bash
cd server
npm run dev           # Start with hot reload
npm run build         # Compile TypeScript to dist/
npm start             # Run compiled server
npm test              # Run server tests
npm run lint          # Lint server code
npm run mcp:stdio     # Run the stdio MCP server manually
npm run watch         # Start the annotation watcher
npm run watch:yolo    # Start the watcher in auto-approve mode
```

## Security

- The server binds to `127.0.0.1` only.
- All requests require a bearer token.
- Screenshots and prompts are saved locally.
- Add `.atc/` to your project's `.gitignore` to avoid committing screenshots.

## Limitations

- Personal use only; not published to addons.mozilla.org.
- Cross-origin iframes and closed Shadow DOM are not supported.
- Source map resolution is best-effort (URLs detected from scripts/styles).
- The extension is a temporary add-on; it must be reloaded after browser restart.

## License

MIT
