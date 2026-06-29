# Goggles UI Copy

A living document for user-facing text in the Goggles extension. Edit the **Proposed** column, then let me know when you're happy with it and I'll apply the changes to the code.

---

## Sidebar Panel (`extension/content.js`)

### Static labels


| Element                          | Current                   | Proposed               | Notes                                                        |
| -------------------------------- | ------------------------- | ---------------------- | ------------------------------------------------------------ |
| Header brand                     | `GOGGLES`                 | `GOGGLES`              | keep as-is                                                   |
| Connection status (disconnected) | `offline`                 | `napping`              | maybe add a Zzz.. or something to make it even more dramatic |
| Connection status (connected)    | `online`                  | `online`               |                                                              |
| Mode toggle (enter)              | `Enter Annotation Mode`   | `start tagging`        |                                                              |
| Mode toggle (exit)               | `Exit Annotation Mode`    | `done`                 |                                                              |
| Token input placeholder          | `Token`                   | `paste token here`     |                                                              |
| Token save button title          | `Save token`              | `save`                 | keep as-is                                                   |
| Clear screenshots button         | `Clear local screenshots` | `clean up screenshots` |                                                              |




### Pins section


| Element              | Current        | Proposed                                | Notes                        |
| -------------------- | -------------- | --------------------------------------- | ---------------------------- |
| Section header       | `Pins`         | `dropped pins`                          |                              |
| Empty state          | `No pins yet.` | `nothing pinned yet — click something!` |                              |
| Pin comment fallback | `No comment`   | `no note`                               | shown when a pin has no text |




### Response section


| Element                | Current                                                  | Proposed                                      | Notes |
| ---------------------- | -------------------------------------------------------- | --------------------------------------------- | ----- |
| Section header         | `Agent`                                                  | `agent`                                       |       |
| Empty state            | `Responses will appear here after you send annotations.` | `your AI buddy's reponses will show up here.` |       |
| Loading state          | `Agent is working on your annotations...`                | `thinking about your notes...`                |       |
| Status label (idle)    | `idle`                                                   | `waiting`                                     |       |
| Status label (loading) | `working`                                                | `working`                                     |       |
| Status label (ready)   | `ready`                                                  | `done`                                        |       |
| Status label (error)   | `error`                                                  | `oops`                                        |       |




### Footer


| Element          | Current                                          | Proposed                                                              | Notes |
| ---------------- | ------------------------------------------------ | --------------------------------------------------------------------- | ----- |
| Send button      | `Send`                                           | `send`                                                                |       |
| Sending state    | `Sending...`                                     | `sending...`                                                          |       |
| Post-send status | `Sent`                                           | `sent!`                                                               |       |
| Privacy note     | `Local-only screenshots. Avoid sensitive pages.` | `screenshots stay on your computer, but avoid sensitive pages, 'kay?` |       |




### Feedback messages


| Element             | Current                      | Proposed                         | Notes      |
| ------------------- | ---------------------------- | -------------------------------- | ---------- |
| No pins to send     | `No annotations to send`     | `no pins to send yet`            |            |
| Send failed         | `Send failed: {message}`     | `couldn't send: {message}`       |            |
| Token saved         | `Token saved.`               | `token saved`                    | keep as-is |
| Token save error    | `Error: {message}`           | `couldn't save token: {message}` |            |
| Screenshots cleared | `Local screenshots cleared.` | `screenshots cleared`            |            |
| Clear failed        | `Clear failed: {message}`    | `couldn't clear: {message}`      |            |


---



## Background Script (`extension/background.js`)

These strings surface in the sidebar status area or error feedback.


| Element          | Current                                                                                                | Proposed                                                                                | Notes |
| ---------------- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- | ----- |
| No pins to send  | `No annotations to send`                                                                               | `no pins to send yet`                                                                   |       |
| Missing token    | `Server token not configured`                                                                          | `no server token set. paste it in the sidebar.`                                         |       |
| Invalid token    | `Invalid token. Copy the current token from the server console and paste it into the Goggles sidebar.` | `that token didn't work. grab the current one from the server console and paste it in.` |       |
| Response timeout | `Timed out waiting for agent response. Check the watcher logs for details.`                            | `hmm...the agent is taking a while to respond. check the watcher logs for details.`     |       |


---



## Agent Prompt (`server/src/prompt-generator.ts`)

This is what Kimi Code CLI sees after calling `get_latest_annotations`.


| Element              | Current                                                                                                                                                                                                                                                                                                                                                                                                                                         | Proposed                                                                                                                                                                                                                                             | Notes |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| Prompt title         | `# Visual Context: {pageTitle}`                                                                                                                                                                                                                                                                                                                                                                                                                 | `# What I'm looking at: {pageTitle}`                                                                                                                                                                                                                 |       |
| Instructions heading | `## Instructions`                                                                                                                                                                                                                                                                                                                                                                                                                               | `## Your move`                                                                                                                                                                                                                                       |       |
| Instructions body    | `You are an AI assistant working with visual context from a webpage. Each annotation above includes a user note, element details, and a reference screenshot. Use this context to answer the user's question, explain the UI, or make the requested changes. If a selector is ambiguous, use the element text content, DOM path, XPath, and screenshot to identify the correct element. Keep changes minimal and verify they render correctly.` | `Here's what I noticed on the page. Each note has a screenshot and element details. Make the changes I asked for, or answer my question. If a selector looks ambiguous, use the text, DOM path, XPath, or screenshot to pin down the right element.` |       |


