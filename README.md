# Goggles

A personal-use Firefox/Zen browser extension for visually annotating webpages and sending structured feedback to Kimi Code CLI via MCP.

## What it does

1. Open any webpage in Firefox or Zen.
2. Press `Cmd+Shift+G` (macOS) or `Ctrl+Shift+G` (Linux/Windows) to open the Goggles sidebar.
3. Click elements on the page to drop numbered pins.
4. Add comments and choose a type (style, content, layout, interaction, other).
5. Click **Send to Kimi Code** to capture element data + screenshots.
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
# Edit .env to set GOGGLES_WORKSPACE to your project directory, if desired.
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

### Start the local server

```bash
cd server
npm run dev
```

The server prints an auth token. Copy it.

### Configure the extension

1. Open the Goggles sidebar (`Cmd+Shift+G` / `Ctrl+Shift+G`).
2. Paste the server token into **Server Token** and click **Save**.
3. The status should change to **Server connected**.

### Annotate and send

1. Click **Enter Annotation Mode**.
2. Hover over elements to see a highlight and tag bubble.
3. Click an element to drop a pin and add a comment.
4. Repeat for all elements you want to annotate.
5. Click **Send to Kimi Code**.

The server saves the session and updates `.atc/latest.json`.

### Pull annotations into Kimi Code CLI

Ask Kimi to apply the annotations. Kimi calls `get_latest_annotations` via MCP, receives the prompt and screenshots, then edits your code. After the call, the session files are deleted automatically.

## Scripts

### Top-level

```bash
npm run lint          # Lint server + extension
npm run test          # Run all tests
npm run dev           # Start the server in dev mode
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
