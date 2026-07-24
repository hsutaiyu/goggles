# Goggles UI Copy

A living document for user-facing text in the Goggles extension.

---

## Sidebar Panel (`extension/content.js`)

### Static labels

| Element                          | Current                   | Proposed               | Notes |
| -------------------------------- | ------------------------- | ---------------------- | ----- |
| Header brand                     | `GOGGLES`                 | `GOGGLES`              | keep as-is |
| Connection status (disconnected) | `offline`                 | `napping`              |       |
| Connection status (connected)    | `online`                  | `online`               |       |
| Mode toggle (enter)              | `Enter Annotation Mode`   | `start tagging`        |       |
| Mode toggle (exit)               | `Exit Annotation Mode`    | `done`                 |       |
| Token input placeholder          | `Token`                   | `paste token here`     |       |
| Token save button title          | `Save token`              | `save`                 |       |
| Project directory input          | `Project directory`       | `project directory`    |       |

### Pins section

| Element              | Current        | Proposed                                | Notes                        |
| -------------------- | -------------- | --------------------------------------- | ---------------------------- |
| Section header       | `Pins`         | `dropped pins`                          |                              |
| Empty state          | `No pins yet.` | `nothing pinned yet — click something!` |                              |
| Pin comment fallback | `No comment`   | `no note`                               | shown when a pin has no text |

### Send status

| Element         | Current                 | Proposed                                      | Notes |
| --------------- | ----------------------- | --------------------------------------------- | ----- |
| Sending state   | `Sending...`            | `sending...`                                  |       |
| No pins to send | `No annotations to send` | `no pins to send yet`                         |       |
| Send failed     | `Send failed: {message}` | `couldn't send: {message}`                    |       |
| Send succeeded  | `Sent`                  | `sent! check the server output or your project files.` | |

### Footer

| Element      | Current                                          | Proposed                                                              | Notes |
| ------------ | ------------------------------------------------ | --------------------------------------------------------------------- | ----- |
| Send button  | `Send`                                           | `send`                                                                |       |
| Privacy note | `Local-only screenshots. Avoid sensitive pages.` | `screenshots stay on your computer, but avoid sensitive pages, 'kay?` |       |

---

## Background Script (`extension/background.js`)

| Element          | Current                                                                                                | Proposed                                                                                | Notes |
| ---------------- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- | ----- |
| No pins to send  | `No annotations to send`                                                                               | `no pins to send yet`                                                                   |       |
| Missing token    | `Server token not configured`                                                                          | `no server token set. paste it in the sidebar.`                                         |       |
| Invalid token    | `Invalid token. Copy the current token from the server console and paste it into the Goggles sidebar.` | `that token didn't work. grab the current one from the server console and paste it in.` |       |

---

## Agent Prompt (`server/src/prompt-generator.ts`)

| Element              | Current                    | Proposed | Notes |
| -------------------- | -------------------------- | -------- | ----- |
| Prompt title         | `# Visual Context: {pageTitle}` | `# What I'm looking at: {pageTitle}` |       |
| Instructions heading | `## Instructions`          | `## Your move` |       |
| Instructions body    | `You are an AI assistant...` | `Here's what I noticed on the page...` |       |

---

*End of UI Copy Document*
