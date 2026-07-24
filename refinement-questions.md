# Goggles Spec Refinement Questions

Use this file to answer the open questions before building. For technical questions, there's a short explanation of what we're really deciding and why it matters.

---

## 1. Product & Naming

### Q1. Final name?

**Suggested default:** `Goggles` (the repo folder is already named `goggles`).

**Your answer:** let's call the project goggles. mainly because its shorter and simpler, and there's the visual element, like it's granting you vision when we're building something together instead of having you rely on headless browsers which can be very unreliable. because i'll mainly be using it to communicate with you.

---

## 2. Core UX Flow (key decisions)

### Q2. One session per tab, or many sessions per tab?

**Suggested default:** One *active* session per tab. Every time the user clicks "send," the current session is archived to disk and the active canvas is cleared.

**Your answer:** if by session you mean one round of feedback, then yeah let's go with one session.

### Q3. When does a session start and end?

**Suggested default:** Session starts on the first pin. Session ends on "send," which archives it and clears the active pins.

**Your answer:** the sessions starts when i click on the extension. then i can start annotating on different elements. i'm also showed a tiny bubble describing the tag of the element i'm hovering on so i know i'm clicking on the right thing. then i can add a comment regarding that element in a floating box that appears. this gets recorded and is shown in a sidebar. i can edit it since at this point it is only recorded. i can continue commenting on more elements in the same way. finally once i'm done, i hit send and all of the feedback is sent to you together.

### Q4. What happens after "send"?

**Suggested default:** Clear all pins and show a confirmation. The archived session stays in `.atc/sessions/` until cleared.

**Your answer:** since all the information is being sent to you it is already included in your context, so we don't need to maintain the feedback or messages i write once i send that information over to you. it is ephemeral in that sense -- limited to one session only. this includes any screenshots you might take. we need to take care this data doesn't start accumulating and taking up space. once you use the screenshots they should be deleted.

**Updated answer:** The server runs Kimi Code CLI directly in the same request, so screenshots are consumed immediately. Session files remain on disk in `.atc/sessions/` for inspection; clear them manually.

---

## 3. Annotation Behavior

### Q5. Pin positioning: element-anchored or viewport-anchored?

**Suggested default:** Element-anchored.

**Your answer:** yes let's go with element-anchored.

### Q6. Draggable pins?

**Suggested default:** Out of MVP.

**Your answer:** let's not think about dragging for now. if i misclick and need to annotate another element, i cancel the annotation and just click again on the correct element and continue from there.

### Q7. Comment type field — user picks or auto-tagged?

**Suggested default:** User picks from a dropdown.

**Your answer:** let's do the dropdown.

### Q8. What if a unique selector can't be generated?

**Suggested default:** Capture best-effort CSS selector, XPath, DOM path, text content, and bounding box.

**Your answer:** okay your suggestion is good.

---

## 4. Data Capture

### Q9. Computed styles: focused list or everything?

**Suggested default:** Focused whitelist of ~20–30 properties.

**Your answer:** not every comment needs to have a category. my messages can be treated as general input to you with regards to something i'm seeing on the screen and then you can use your best judgment to understand what it means or ask a followup question. i'll try to be as specific as possible. i don't want to be forced to comment on some specific css variable, etc.

**Updated answer:** Use a focused whitelist of computed styles; the user still writes free-form comments.

### Q10. Source maps in the data model?

**Suggested default:** Keep the field in the schema but leave it empty in MVP.

**Your answer:** let's implement this from the get go since it'll help you navigate to the exact spot that needs to be worked on in the code.

**Updated answer:** Source map support is removed for simplicity. Selectors, XPath, DOM path, text, and screenshots provide sufficient context.

### Q11. Shadow DOM / iframe support?

**Suggested default:** Top-level document only.

**Your answer:** let's support this too.

**Updated answer:** Top-level document only for MVP. Cross-origin iframes and closed Shadow DOM are limitations.

---

## 5. Architecture & Tech Stack

### Q12. Plain JS or TypeScript?

**Suggested default:** TypeScript for the server, plain JS for the extension.

**Your answer:** okay let's go with your suggestion.

### Q13. Who crops zoned screenshots?

**Suggested default:** Extension captures full tab; server crops with `sharp`.

**Your answer:** let's go with your suggestion. a thought: let's make sure the screenshots have sufficient extra buffer around the thing i've annotated so you have enough visual context to interpret the screenshot properly.

### Q14. Server runtime model?

**Suggested default:** A single repo with `extension/` and `server/`. Clone-and-run.

**Your answer:** let's go with your suggestion. also, this is for personal use (for now at least. we won't be sharing this with anyone else)

### Q15. Server workspace path resolution?

**Suggested default:** Save to `./.atc/sessions/` relative to the server's current working directory. Allow override via `GOGGLES_WORKSPACE`.

**Your answer:** let's go with your suggestion.

---

## 6. Integration with Kimi Code CLI

### Q16. How does the server invoke Kimi Code CLI?

**Suggested default:** The server runs `kimi` directly via `execFile` in response to each `/api/annotate` request. No MCP, no watcher, no polling.

**Your answer:** i'm pretty sure you support mcp with the cli.

**Updated answer:** The server invokes `kimi --work-dir <dir> --prompt <prompt> --image <path> ... --yolo --print` directly. This removes the need for MCP, a watcher process, and response polling.

### Q17. MCP vs file fallback?

**Suggested default:** Always write files and expose via MCP.

**Your answer:** okay let's do your suggestion for the first version.

**Updated answer:** No MCP. Files are written for inspection; the server runs Kimi directly.

### Q18. How do screenshots reach Kimi Code CLI?

**Suggested default:** `file://` URIs via MCP.

**Your answer:** i'm sure you have mcp capabilities. let's go with the via mcp option.

**Updated answer:** Screenshot paths are passed to `kimi` via `--image` arguments.

---

## 7. Security & Privacy

### Q19. Localhost server security?

**Suggested default:** Random bearer token in HTTP header.

**Your answer:** can we use some light authentication right from the get go? what options do we have?

**Updated answer:** Random bearer token printed on server startup; required for all `/api/*` endpoints.

### Q20. Sensitive data in screenshots?

**Suggested default:** Warning in sidebar and `.atc/` in `.gitignore`.

**Your answer:** yes, your suggestion is okay.

---

## 8. Scope & Distribution

### Q21. Zen-only, or generic Firefox?

**Suggested default:** Firefox-compatible WebExtension.

**Your answer:** yes let's go with firefox-compatbile.

### Q22. Is publication to addons.mozilla.org a goal?

**Suggested default:** Not for MVP.

**Your answer:** we're not publishing this. this is just so i can communicate with you when we're working together on stuff.

### Q23. Testing strategy?

**Suggested default:** Manual extension testing; unit tests for server utilities.

**Your answer:** default sounds good.

---

## 9. Additional Open Questions

### Q24. What is the keyboard shortcut for toggling annotation mode?

**Suggested default:** `Ctrl+Shift+A`.

**Your answer:** let's go with `cmd+shift+I`.

### Q25. Toolbar button, sidebar, or both?

**Suggested default:** Both.

**Your answer:** let's just do a nice sidebar with everything controlled from there.

**Updated answer:** A single floating panel controlled from the toolbar icon and keyboard shortcut.

### Q26. Dark mode?

**Suggested default:** Respect system preference.

**Your answer:** dark. dark always no matter what lol.

### Q27. Undo/redo?

**Suggested default:** Out of MVP.

**Your answer:** we don't need undo for now.

### Q28. How should we handle page navigation inside a tab?

**Suggested default:** Discard active pins on navigation.

**Your answer:** yeah your suggestion is fine. i must either record or delete the annotation before moving to a new page.

### Q29. Rich formatting in comments?

**Suggested default:** Plain text.

**Your answer:** yeah let's stick to plain text.

### Q30. Should the server clean up old sessions automatically?

**Suggested default:** No automatic cleanup in MVP.

**Your answer:** okay let's go with your suggestion.

---

## Summary of Locked-in Decisions

- **Name:** Goggles
- **Sessions:** One active session per tab; archive on send
- **Pins:** Element-anchored; no drag; user picks comment type
- **Selectors:** Best-effort CSS + XPath + DOM path + text + screenshot fallback
- **Computed styles:** Focused whitelist, non-defaults only
- **Shadow DOM / iframes:** Out of MVP
- **Languages:** TypeScript server, plain JS extension
- **Screenshot cropping:** Server-side with `sharp`
- **Server model:** Clone-and-run repo, workspace at `./.atc/`, overridable via `GOGGLES_WORKSPACE`
- **Kimi integration:** Server invokes `kimi` directly via `execFile`
- **Screenshots:** Passed to `kimi` via `--image` arguments
- **Security:** `127.0.0.1` only, random bearer token
- **Privacy:** Local-only warning; recommend `.gitignore` for `.atc/`
- **Browser:** Firefox-compatible, works in Zen
- **Distribution:** Side-loaded, not AMO
- **Testing:** Manual for extension, unit tests for server utilities
- **Shortcut:** `Cmd+Shift+I` / `Ctrl+Shift+I`
- **Panel:** Single floating panel, always dark

---

*End of Refinement Questions*
