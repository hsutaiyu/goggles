# Goggles Spec Refinement Questions

Use this file to answer the open questions before we start building. For technical questions, there's a short explanation of what we're really deciding and why it matters.

My suggested defaults are listed under each question. You can accept, modify, or replace them.

---

## 1. Product & Naming

### Q1. Final name?

What should the project be called?

**Why it matters:** This determines folder names, package names, the extension's display name, and the MCP server name.

**Suggested default:** `Goggles` (the repo folder is already named `goggles`). The generated artifact can be called an "annotation session" or "visual feedback prompt."

**Your answer:**

let's call the project goggles. mainly because its shorter and simpler, and there's the visual element, like it's granting you vision when we're building something together instead of having you rely on headless browsers which can be very unreliable. because i'll mainly be using it to communicate with you.

---

## 2. Core UX Flow (key decisions)

### Q2. One session per tab, or many sessions per tab?

Do we allow only one active annotation session at a time per tab, or can the user create multiple saved sessions from the same tab?

**Why it matters:**

- One session = simpler code and UI.
- Multiple sessions = more flexible for comparing rounds of feedback, but needs session management UI.

**Suggested default:** One *active* session per tab. Every time the user clicks "Send to Kimi Code," the current session is archived to disk/MCP and the active canvas is cleared. Old sessions are read-only.

**Your answer:**

if by session you mean one round of feedback, then yeah let's go with one session.

---

### Q3. When does a session start and end?

- Start: when the user opens the extension, drops the first pin, or loads the page?
- End: when they click "Send," close the tab, or manually reset?

**Why it matters:** This affects storage lifecycle, when screenshots are captured, and how accidental data loss is handled.

**Suggested default:** Session starts on the first pin. Session ends on "Send to Kimi Code," which archives it and clears the active pins. Closing the tab without sending discards the active session (we can warn before closing if there are unsent pins).

**Your answer:**

the sessions starts when i click on the extension. then i can start annotating on different elements. i'm also showed a tiny bubble describing the tag of the element i'm hovering on so i know i'm clicking on the right thing. then i can add a comment regarding that element in a floating box that appears. this gets recorded and is shown in a sidebar. i can edit it since at this point it is only recorded. i can continue commenting on more elements in the same way. finally once i'm done, i hit send and all of the feedback is sent to you together.

---

### Q4. What happens after "Send to Kimi Code"?

After the payload is sent, should the pins disappear, stay visible, or be marked as "sent"?

**Why it matters:** If pins stay, the user might accidentally send duplicates. If they disappear, the user loses visual context immediately.

**Suggested default:** Clear all pins and show a confirmation like "Sent — saved to `.atc/sessions/2026-06-21_...`." The archived session can be reopened from the sidebar history.

**Your answer:**

since all the information is being sent to you it is already included in your context, so we don't need to maintain the feedback or messages i write once i send that information over to you. it is ephemeral in that sense -- limited to one session only. this includes any screenshots you might take. we need to take care this data doesn't start accumulating and taking up space. once you use the screenshots they should be deleted.

---

## 3. Annotation Behavior

### Q5. Pin positioning: element-anchored or viewport-anchored?

Should a pin stay attached to the DOM element it was placed on, or should it stay at a fixed screen coordinate?

**Why it matters:**

- Element-anchored: pin moves with scroll, resize, and dynamic content. Better for responsive pages.
- Viewport-anchored: simpler, but pins drift when the page scrolls or resizes.

**Suggested default:** Element-anchored. We recalculate pin position on scroll and resize. We still store the original click coordinates relative to the element.

**Your answer:**

yes let's go with element-anchored.

---

### Q6. Draggable pins — what does dragging do?

The spec mentions "dragging pins if the user wants to adjust the exact anchor point." Should MVP support this, and if so, what does dragging actually change?

**Why it matters:** Dragging can mean either (a) moving the visual dot to a less cluttered spot, or (b) re-anchoring the annotation to a different element. These need different implementations.

**Suggested default:** Out of MVP. Pins are placed by clicking the target element. Dragging can be added later.

**Your answer:**

let's not think about dragging for now. if i misclick and need to annotate another element, i cancel the annotation and just click again on the correct element and continue from there.

---

### Q7. Comment type field — user picks or auto-tagged?

The data model includes `type: "style" | "content" | "layout" | "interaction" | "other"`. Who decides the type?

**Why it matters:** If auto-tagged, we need heuristic logic (e.g., keywords like "color" → style). If user-picked, we need a small dropdown in the UI.

**Suggested default:** User picks from a dropdown in the comment card. Default is "style" since most visual feedback is styling.

**Your answer:**

let's do the dropdown.

---

### Q8. What if a unique selector can't be generated?

Some pages use CSS Modules, scoped classes, or autogenerated IDs, making a stable CSS selector impossible. What should we fall back to?

**Why it matters:** If the coding agent can't locate the element, the whole annotation is useless. We need a chain of fallbacks.

**Suggested default:** Always capture and store all of these: best-effort CSS selector, full XPath, DOM ancestry path, element text content, and bounding box + screenshot. The prompt generator tells Kimi to use the most stable identifier available.

**Your answer:**

okay your suggestion is good.

---

## 4. Data Capture

### Q9. Computed styles: all non-defaults, or a curated whitelist?

When an element is pinned, should we record every computed CSS property that differs from the browser default, or only a focused set?

**Why it matters:**

- All non-defaults can still be 50–100 properties, wasting context tokens and burying useful info.
- A curated list is more readable and token-efficient, but might miss edge cases.

**Suggested default:** Curated whitelist of ~20–30 properties covering color, typography, spacing, sizing, borders, display, and position. Also include any custom CSS variables (`--`*). Only include values that differ from the default.

**Your answer:**

not every comment needs to have a category. my messages can be treated as general input to you with regards to something i'm seeing on the screen and then you can use your best judgment to understand what it means or ask a followup question. i'll try to be as specific as possible. i don't want to be forced to comment on some specific css variable, etc.

---

### Q10. Source maps in the data model?

The schema reserves `sourceMap?: { file, line, column }`. Should we implement source-map resolution in MVP, or just leave the field empty?

**Why it matters:** Source maps would let Kimi jump directly to the React/Vue/TSX source file, but detecting and resolving them inside a browser extension is nontrivial.

**Suggested default:** Keep the field in the schema but leave it `null` in MVP. Implement source-map resolution as a future enhancement.

**Your answer:**

let's implement this from the get go since it'll help you navigate to the exact spot that needs to be worked on in the code.

---

### Q11. Shadow DOM / iframe support?

Should the MVP support annotating elements inside `<iframe>` or Shadow DOM trees?

**Why it matters:** The overlay is injected into the main document. Reaching into iframes or shadow roots requires extra permission and message-passing logic.

**Suggested default:** Explicitly out of scope for MVP. Annotate the top-level document only. We can note this limitation in the README.

**Your answer:**

let's support this too.

---

## 5. Architecture & Tech Stack

### Q12. Plain JS or TypeScript?

Should the extension and server be written in plain JavaScript or TypeScript?

**Why it matters:**

- Plain JS = no build step, faster to iterate.
- TypeScript = type safety and better editor support, but needs a build/bundler step.
- The spec says "no build step required," which conflicts with using TypeScript.

**Suggested default:** TypeScript for the server (Node.js, easy to compile), plain JavaScript for the browser extension (load directly into Zen without bundling).

**Your answer:**

okay let's go with your suggestion.

---

### Q13. Who crops zoned screenshots?

Firefox can only capture the full tab. To get a cropped screenshot of one element, someone has to crop it. Should the extension crop, or the server?

**Why it matters:** Cropping in the extension requires a canvas library inside the content script. Cropping on the server is easier (using `sharp` or PIL) but requires sending the full screenshot from the browser.

**Suggested default:** The extension captures the full tab and sends it to the server. The server crops each element zone using `sharp`.

**Your answer:**

let's go with your suggestion. a thought: let's make sure the screenshots have sufficient extra buffer around the thing i've annotated so you have enough visual context to interpret the screenshot properly.

---

### Q14. Server runtime model

How should a user install and run the local companion server?

**Why it matters:** This determines packaging, documentation, and how easily someone else can use Goggles.

**Options:**

- Global CLI tool (`npm install -g goggles-server`)
- Per-project dependency (added to each codebase's `package.json`)
- Standalone repo you clone and run (`npm install && npm run dev`)

**Suggested default:** A single repo with `extension/` and `server/`. Users clone it once, start the server with `npm run dev`, and load the extension in Zen. We can package it later.

**Your answer:**

let's go with your suggestion. also, this is for personal use (for now at least. we won't be sharing this with anyone else)

---

### Q15. Server workspace path resolution

Where should the server save generated prompts and screenshots?

**Why it matters:** If the server runs from one folder but the user's project is in another, the saved files might end up in the wrong place. We need a predictable default and an override.

**Suggested default:** Save to `./.atc/sessions/` relative to the server's current working directory. Allow override via an environment variable like `GOGGLES_WORKSPACE`.

**Your answer:**

let's go with your suggestion.

---

## 6. Integration with Kimi Code CLI

### Q16. MCP transport: HTTP, stdio, or SSE?

How does Kimi Code CLI talk to the local server? The spec shows `kimi mcp add --transport http ...`.

**Why it matters:** Kimi Code CLI may or may not support HTTP MCP servers depending on its version. `stdio` is the most widely supported MCP transport today. We need to match what Kimi CLI actually supports.

**What MCP means here:** Model Context Protocol is how coding agents like Kimi CLI discover tools and pull context from external programs. A "transport" is just the pipe the agent uses to talk to that program.

**Suggested default:** Support both:

- `stdio` MCP server mode for Kimi CLI compatibility.
- HTTP server mode for the browser extension to POST annotations.
- Both read from the same data store.

**Your answer:**

i'm pretty sure you support mcp with the cli.

---

### Q17. MCP vs file fallback: priority?

If MCP is available, should we still write files to disk? Or is it one or the other?

**Why it matters:** Writing files gives the user an audit trail and lets them manually drag the prompt into Kimi. Relying only on MCP means if MCP isn't configured, nothing is retained.

**Suggested default:** Always write files to `.atc/sessions/` as the source of truth, and additionally expose the latest session via MCP so Kimi CLI can pull it automatically.

**Your answer:**

okay let's do your suggestion for the first version.

---

### Q18. How do screenshots reach Kimi Code CLI?

Should screenshots be referenced as file paths, inline base64, or `file://` URIs?

**Why it matters:** Kimi CLI needs to actually see the images. File paths are smallest but require the CLI to be run from the right directory. Base64 is self-contained but inflates prompt size. `file://` URIs work well with MCP.

**Suggested default:**

- In `prompt.md`: use relative file paths (e.g., `./zones/pin-1-zone.png`) so the user can drag the whole session folder into Kimi.
- Via MCP: return absolute `file://` URIs pointing to the saved files.

**Your answer:**

i'm sure you have mcp capabilities. let's go with the via mcp option.

---

## 7. Security & Privacy

### Q19. Localhost server security

The server runs on `localhost:8765`. Should we restrict who can connect to it?

**Why it matters:** Any website or program on the user's machine could theoretically POST to `localhost`. Binding to `127.0.0.1` limits it to the local machine, but malicious local scripts could still abuse it.

**Suggested default:** Bind to `127.0.0.1` only. No authentication in MVP (localhost-only trust model). Optionally check the `Origin` header to reject requests not from the extension.

**Your answer:**

can we use some light authentication right from the get go? what options do we have?

---

### Q20. Sensitive data in screenshots

Screenshots may include private dashboards, emails, or login pages. How should we handle this?

**Why it matters:** Even though data stays local, the user might accidentally capture sensitive information and later commit it if `.atc/` isn't gitignored.

**Suggested default:** Add a one-line warning in the sidebar: "Screenshots are saved locally only. Avoid annotating sensitive pages." Also recommend adding `.atc/` to `.gitignore` in the README.

**Your answer:**

yes, your suggestion is okay.

---

## 8. Scope & Distribution

### Q21. Zen-only, or generic Firefox?

Should Goggles work only in Zen Browser, or in any Firefox-based browser?

**Why it matters:** Zen has a sidebar API and compact UI, but the core extension is just a Firefox WebExtension. Targeting generic Firefox gives us a bigger test surface and avoids Zen-specific quirks.

**Suggested default:** Target Firefox-compatible WebExtension. It should work in Zen and standard Firefox. Avoid Zen-only APIs unless absolutely necessary.

**Your answer:**

yes let's go with firefox-compatbile.

---

### Q22. Is publication to addons.mozilla.org a goal?

Do you want to eventually publish this on Mozilla's add-on store?

**Why it matters:** AMO has strict review rules, especially for permissions like `<all_urls>` and injecting scripts into pages. Building for AMO from the start avoids rework.

**Suggested default:** Not for MVP. Side-load via `about:debugging` during development. AMO publication can be a later milestone.

**Your answer:**

we're not publishing this. this is just so i can communicate with you when we're working together on stuff. so we don't have any such limitations.

---

### Q23. Testing strategy

How much automated testing do we want?

**Why it matters:** Browser extensions are hard to unit-test. Server-side logic (selector ranking, prompt generation, cropping) is easy to test.

**Suggested default:** Manual testing for the extension. Unit tests for server-side utilities using Node's built-in `node:test`. Add tests for selector generation, prompt generation, and screenshot cropping.

**Your answer:**

default sounds good.

---

## 9. Additional Open Questions

### Q24. What is the keyboard shortcut for toggling annotation mode?

The spec suggests `Ctrl+Shift+A`. Is that final?

**Why it matters:** Shortcuts can conflict with other extensions or OS-level shortcuts.

**Suggested default:** `Ctrl+Shift+A` (or `Cmd+Shift+A` on macOS if Firefox maps it correctly).

**Your answer:**

let's go with `cmd+shift+I`. i just confirmed it isn't used for anything else.

---

### Q25. Should the extension show a toolbar button, a sidebar, or both?

The spec prefers a sidebar. Should there also be a toolbar icon to quickly toggle annotation mode?

**Why it matters:** A toolbar button is faster to access; a sidebar is better for reviewing/editing all pins.

**Suggested default:** Both. Toolbar button toggles annotation mode on/off. Sidebar opens the pin list and session controls.

**Your answer:**

let's just do a nice sidebar with everything controlled from there.

---

### Q26. What should the sidebar look like in dark mode?

Zen defaults to dark mode. Should the sidebar follow `prefers-color-scheme` or always be dark?

**Why it matters:** A light sidebar in a dark browser looks jarring.

**Suggested default:** Respect `prefers-color-scheme: dark` by default, with a dark-first theme since Zen is dark by default.

**Your answer:**

dark. dark always no matter what lol.

---

### Q27. Should we support undo/redo for pin actions?

If a user accidentally deletes a pin, should they be able to undo?

**Why it matters:** Undo/redo improves UX but adds state management complexity.

**Suggested default:** Out of MVP. Provide a simple "Delete" button with no undo, but archive deleted pins only if already sent. A confirmation toast like "Pin deleted" is enough.

**Your answer:**

we don't need undo for now.

---

### Q28. How should we handle page navigation inside a tab?

If the user navigates to a different page while annotating, what happens to the active session?

**Why it matters:** Selectors from the old page won't match the new page, so keeping pins makes no sense.

**Suggested default:** On `beforeunload` or navigation, warn the user if there are unsent pins. Discard active pins after navigation.

**Your answer:**

yeah your suggestion is fine. i must either record or delete the annotation before moving to a new page.

---

### Q29. Should comments support rich formatting (markdown, mentions, etc.)?

Do comments need bold, links, code blocks, or just plain text?

**Why it matters:** Plain text is simpler. Markdown lets users paste code snippets but needs sanitization.

**Suggested default:** Plain text in MVP. The prompt generator wraps the comment in markdown, but the user's raw comment is plain text.

**Your answer:**

yeah let's stick to plain text.

---

### Q30. Should the server clean up old sessions automatically?

Should we delete sessions older than N days to save disk space?

**Why it matters:** Screenshots can pile up quickly. Automatic cleanup is convenient but risks losing useful history.

**Suggested default:** No automatic cleanup in MVP. Provide a manual "Clear session history" button in the sidebar later.

**Your answer:**

okay let's go with your suggestion.

---

## Summary of Suggested Defaults

If you just want to accept all the defaults, the MVP looks like:

- **Name:** Goggles
- **Sessions:** One active session per tab; archive on send
- **Pins:** Element-anchored; no drag; user picks comment type
- **Selectors:** Best-effort CSS + XPath + DOM path + text + screenshot fallback
- **Computed styles:** Curated whitelist, non-defaults only
- **Shadow DOM / iframes:** Out of MVP
- **Languages:** TypeScript server, plain JS extension
- **Screenshot cropping:** Server-side with `sharp`
- **Server model:** Clone-and-run repo, workspace at `./.atc/`, overridable via `GOGGLES_WORKSPACE`
- **MCP:** stdio mode for Kimi CLI + HTTP mode for extension; always write files
- **Screenshots:** Relative paths in prompt, `file://` URIs via MCP
- **Security:** `127.0.0.1` only, localhost trust model
- **Privacy:** Local-only warning; recommend `.gitignore` for `.atc/`
- **Browser:** Firefox-compatible, works in Zen
- **Distribution:** Side-loaded, not AMO yet
- **Testing:** Manual for extension, unit tests for server utilities

---

*Fill in your answers above, then let me know when you're done. I'll update the main spec accordingly and we can move to implementation planning.*
---

## Part 2: Follow-Up Questions

These came up after reading your answers. They're the remaining details we need before implementation.

---

### Q31. Computed styles: focused list or everything?

When you click an element, the extension can automatically record its CSS properties. Should we capture a focused list of useful ones, or every computed property?

**Why it matters:** Capturing everything (often 50–100 properties) buries the useful info and wastes context tokens. A focused list is more readable.

**Example of what's captured automatically:**
```
color: rgb(255, 255, 255)
backgroundColor: rgb(59, 130, 246)
fontSize: 16px
padding: 12px 24px
```

**Suggested default:** Focused list of ~20–30 properties covering color, typography, spacing, sizing, borders, display, and position. Plus any custom CSS variables.

**Your answer:**

yeah let's go with your suggestion

---

### Q32. Source maps: best-effort or full resolution?

You want source maps implemented from the start. The practical question is how deep we go in MVP.

**Why it matters:** Source maps are usually only present in dev builds. They map minified runtime code back to source files, but they don't automatically tell us "this CSS class came from `Button.tsx:42`." Getting that level of precision is closer to browser-devtools functionality and may not be reliable across all projects.

**Suggested default:** Best-effort MVP approach:
- Capture whether a source map is available for the page's JS/CSS.
- Store the source map URL and any parsed mappings we can get.
- For most annotations, `sourceMap` may still be `null` unless the dev server exposes it.

**Your answer:**

okay i'll take your suggestion. thought: can you access dev tools and improve this functionality without affecting performance too much? if yes, go ahead and do it. if not, i'll trust your judgement either way.

---

### Q33. Shadow DOM / iframe support: what scope?

You want to support Shadow DOM and iframes. There's a range of difficulty.

**Why it matters:**
- Same-origin iframes + open Shadow DOM: reasonable for MVP.
- Cross-origin iframes: require extra permissions and message-passing.
- Closed Shadow DOM: can't be pierced without browser-level access.

**Suggested default:** Support same-origin iframes and open Shadow DOM in MVP. Document closed/cross-origin as limitations.

**Your answer:**

i'll go with your suggestion. but you can have browser level access if you need to.

---

### Q34. When exactly should session data be deleted?

You said screenshots should be deleted once I "use" them. The timing depends on how Kimi receives the data.

**Why it matters:**
- In MCP mode, we know exactly when Kimi calls `get_latest_annotations`, so we can delete right after.
- In file fallback mode, there's no signal that Kimi has read the files.

**Suggested default:**
- In MCP mode: delete the session folder immediately after `get_latest_annotations` returns.
- In file fallback mode: delete the previous session when a new "Send" happens.
- Alternatively: skip file fallback in MVP and go MCP-only, making cleanup simple.

**Your answer:**

let's do mcp-only.

---

### Q35. What kind of localhost authentication?

You asked for light authentication. The threat we're protecting against is other local programs or websites POSTing to `localhost:8765`.

**Why it matters:** We want to keep it simple but not leave the server completely open.

**Options:**
| Approach | Complexity | Security |
|---|---|---|
| Random token in HTTP header | Low | Good enough |
| HMAC signature of payload | Medium | Better |
| mTLS / client certificates | High | Overkill |
| No auth, bind to 127.0.0.1 only | Lowest | Okay for personal use |

**Suggested default:** Generate a random token when the server starts. The extension stores it and sends it in the `Authorization: Bearer <token>` header with every request.

**Your answer:**

okay i'll take your suggestion with the random token.

---

### Q36. How do you open the sidebar?

You want just a sidebar, no toolbar button. In Firefox/Zen, sidebars are usually opened via a toolbar button click, keyboard shortcut, or browser menu.

**Why it matters:** We need a reliable way for you to open the sidebar and start annotating.

**Suggested default:** `Cmd+Shift+I` opens the sidebar and activates annotation mode. The extension icon in the toolbar can also open the sidebar.

**Your answer:**

yeah your suggestion is good.

---

### Q37. How much padding around zoned screenshots?

You wanted extra buffer around annotated elements so the screenshot has enough visual context.

**Why it matters:** Too little buffer and the screenshot is confusing; too much and it stops being a "zoned" screenshot.

**Options:**
- Fixed: e.g., 40px on all sides
- Percentage: e.g., 25% of element width/height
- Hybrid: e.g., the larger of 40px or 25%

**Suggested default:** Use the larger of 40px or 25% of the element's dimensions.

**Your answer:**

yeah your suggestion sounds good.

---

*Fill in your answers above, then let me know. We'll lock the spec and start implementation planning.*
