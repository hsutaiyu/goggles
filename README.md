# Goggles

A personal-use Firefox/Zen browser extension for visually annotating webpages and sending structured feedback to Kimi Code CLI.

## What it does

1. Open any webpage in Firefox or Zen.
2. Press `Cmd+Shift+I` (macOS) or `Ctrl+Shift+I` (Linux/Windows) to open the Goggles panel.
3. Click elements on the page to drop numbered pins.
4. Add comments and choose a type (style, content, layout, interaction, other).
5. Click **send** to capture element data + screenshots.
6. The local server runs Kimi Code CLI with the prompt and screenshots and applies your requested changes.

## Project structure

```
goggles/
├── extension/      # Firefox WebExtension
├── server/         # Local Node.js companion server
└── README.md       # This file
```

## Prerequisites

- [Node.js](https://nodejs.org/) 20 or later
- Firefox or Zen Browser
- Kimi Code CLI installed locally (`kimi`)

## Installation

### 1. Install dependencies

```bash
cd server
npm install
cd ..
npm install
```

### 2. Configure the server (optional)

```bash
cd server
cp .env.example .env
# Edit .env to set GOGGLES_WORKSPACE, if desired.
# By default the server generates a random token on startup.
# Set GOGGLES_AUTH_TOKEN only if you prefer a fixed token.
```

### 3. Load the extension in Firefox/Zen

1. Open `about:debugging` in Firefox/Zen.
2. Click **This Firefox** → **Load Temporary Add-on**.
3. Select `extension/manifest.json`.

## Usage

### Start the local server

```bash
npm run dev
```

The server prints an auth token. Copy it.

### Configure the extension

1. Open the Goggles panel (`Cmd+Shift+I` / `Ctrl+Shift+I`).
2. Paste the server token into **paste token here** and click **→**.
3. The status should change to **online**.
4. Optionally set the project directory so Kimi edits the right codebase.

If you see an invalid token error, the server generated a new random token after restarting. Copy the current token from the server console and paste it into the extension.

### Annotate and send

1. Click **start tagging**.
2. Hover over elements to see a highlight and tag bubble.
3. Click an element to drop a pin and add a comment.
4. Repeat for all elements you want to annotate.
5. Click **send**.

The server saves the session, generates a prompt, and runs Kimi Code CLI with the screenshots. When Kimi finishes, the result is returned to the extension. The session files remain in `.atc/sessions/<id>/` until you clear them.

## Scripts

### Top-level

```bash
npm run lint      # Lint server + extension
npm run test      # Run all tests
npm run check     # Lint + test
npm run dev       # Start the server with hot reload
```

### Server

```bash
cd server
npm run dev       # Start with hot reload
npm run build     # Compile TypeScript to dist/
npm start         # Run compiled server
npm test          # Run server tests
npm run lint      # Lint server code
```

## Security

- The server binds to `127.0.0.1` only.
- All requests require a bearer token.
- Screenshots and prompts are saved locally.
- Add `.atc/` to your project's `.gitignore` to avoid committing screenshots.

## Limitations

- Personal use only; not published to addons.mozilla.org.
- Cross-origin iframes and closed Shadow DOM are not supported.
- The extension is a temporary add-on; it must be reloaded after browser restart.

## License

MIT
