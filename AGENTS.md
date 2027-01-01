# Agent Setup and Operating Brief

You are setting up and maintaining **Goggles** for the user.

**Core rule:** The user should never have to run `npm` commands, edit `.env` files by hand, or debug server ports. You handle installation, testing, CLI detection, token generation, and starting the companion server. The user only loads the Manifest V3 extension once in Chrome, Arc, Brave, Edge, Firefox, or Zen and drops pins on webpages with `Alt+Shift+G`.

---

## First-time setup sequence

Walk through these five stages in order whenever a user asks you to set up Goggles. Keep terminal plumbing quiet unless something fails.

### Stage 1: Verify the runtime and install dependencies

1. Confirm `node --version` is 20 or higher.
2. Install dependencies and run the full check suite silently:
   ```bash
   npm install
   npm run check
   ```
   Confirm ESLint, `tsc --noEmit`, and all server and extension unit tests pass.

### Stage 2: Detect installed coding agents and check port availability

1. Check which supported coding CLIs are available on `PATH`:
   ```bash
   for bin in claude codex kimi; do command -v "$bin" || true; done
   ```
2. Check whether port `8766` (the default `GOGGLES_PORT`) is free on `127.0.0.1`. If it is occupied, pick the next free local port (for example `8767`) to propose in Stage 3.

### Stage 3: Configure `server/.env`

Ask the user one quick question (or use sensible defaults and tell them what you picked):
- Which agent runner do they want (`auto` by default, or explicitly `claude`, `codex`, `kimi`, `custom`, or `prompt-only`)?
- Do they want a fixed persistent bearer token saved in `server/.env` so they never have to re-paste a token after restarting the server? *(Recommended: yes.)*

Generate a 256-bit token and write `server/.env` from `server/.env.example`:

```bash
TOKEN=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")
```

Set `GOGGLES_PORT`, `GOGGLES_AGENT`, `GOGGLES_AUTH_TOKEN`, and (if `GOGGLES_AGENT=custom`) `GOGGLES_AGENT_CMD`. Never commit `server/.env`.

### Stage 4: Start the local companion server and verify health

1. Start the companion server in the background:
   ```bash
   npm run dev
   ```
   *(If the user wants Goggles available across terminal restarts, offer to run `npm run build` and set up a background service such as a macOS LaunchAgent or systemd user unit.)*
2. Verify `http://127.0.0.1:<port>/api/health` responds with HTTP `200` and confirm the active agent runner reported by the server.

### Stage 5: Hand off the browser step cleanly

Browsers require a manual step to load unsigned local extensions. Give the user the exact path and instructions matching their browser:

- **Chrome / Arc / Brave / Edge (persists across restarts):**
  Open `chrome://extensions` (or `brave://extensions` / `edge://extensions`), turn on **Developer mode**, click **Load unpacked**, and select the exact absolute folder `<repo>/extension`.
- **Firefox / Zen:**
  Open `about:debugging` → **This Firefox** → **Load Temporary Add-on**, and select `<repo>/extension/manifest.json`.

Then give them:
1. Their exact bearer token (and custom `http://127.0.0.1:<port>` URL if you chose a non-default port).
2. A 10-second smoke test: open any webpage, press **`Alt+Shift+G`** (or click the Goggles toolbar icon), paste the token, click **→** (`online · <agent>`), click **start tagging**, drop a pin, switch to **ask**, press `Esc`, and click **ask**.

---

## Ongoing maintenance

Whenever the user asks in plain language:
- **Switch agent runners** (`claude`, `codex`, `kimi`, `custom`, `prompt-only`, or `auto`): update `GOGGLES_AGENT` (and `GOGGLES_AGENT_CMD` if custom) in `server/.env`, restart the server, and confirm `/api/health`.
- **Change ports or rotate the bearer token:** update `server/.env`, restart the server, and give the user the new token or URL to paste into the panel.
- **Ignore session folders in a target repo:** add `.atc/` to that project’s `.gitignore` when the user starts using Project mode on a codebase.
- **Troubleshoot connection issues:** check whether the companion server is running on the configured port, verify `/api/health`, and check token parity between `server/.env` and the extension panel.
