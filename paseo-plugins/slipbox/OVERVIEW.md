# Slip-box

Attach, read, settle, and capture Markdown notes from a local slip-box folder directly inside Paseo. Works on desktop, web, iOS, and Android.

## Capabilities

- **Composer attachment source (Attach Slip):** Open the attachment menu in any chat or draft composer to search slips by title, file name, folder, kind, emoji, `about:` project, settled state, or body text. Open memos rank first sorted by most recently modified. Selecting a slip attaches a text snapshot including its relative path, absolute host path, wiki link (`[[name]]`), kind, status, and Markdown contents (snapshots over 32 KiB truncate cleanly with the file path).
- **Slip file panel (`.md`, `.markdown`):** Choose **Slip** in Paseo's file panel picker, **Open with...**, or **Settings -> Files**. Files inside the slip-box (or with slip front matter) display a compact metadata header (emoji, kind, open or settled status, due date, `about`, clickable `from` wiki links, and external `source` links), live reload on disk edits, one-tap **Settle**, **Save & settle**, and **Reopen** buttons (settling writes `settled: <today>` and `settled_by: stefan via paseo`; Save & settle adds `settled_as: saved`), a **Copy [[link]]** button (copies the slip's `[[name]]`), clickable `[[wiki]]` links, inline `![[image]]` embeds, collapsible `![[slip]]` embed cards (settled embeds start collapsed), folds, choices, a collapsible **Referenced by** backlinks footer, and a **Preview / Source** toggle for quick edits. Files under `captures/` stay read-only by convention. Plain Markdown files outside the slip-box render cleanly without slip metadata chrome.
  - **Folds:** `<details>` blocks (with `<summary>…</summary>` as the first non-blank line, each tag on its own line, at most three spaces in, outside fenced code) show as one muted `▸` line with the summary; a click opens the body behind a thin rule on the left. `<details open>` starts open. Folds nest, and work inside embedded slip cards too. Same reading as chat embeds (`noice-chat-embeds`) and the slip-box desk. The tab remembers which folds you opened or closed, by their summary line, so a fold stays as you left it when the file changes above it or the panel reloads.
  - **Choices (web and desktop app):** links written `[label](<@answer>)` look as they do in a chat (`noice-chat-choices`): tinted while open, filled in while picked, and hovering one whose answer says more than its label shows the full answer. A click toggles the answer as its own line in the message box of the chat named by the memo's `owner: session:<id>` (a Paseo agent id, or the provider's own session id), whether or not its tab is open; it never leaves the panel. Typing in that message box updates which choices show as picked.
  - **Answered questions:** consecutive lines holding choices are one question. A question under a `## Decided` heading, or with a line starting "Decided" right after its choices, is answered: its choices drop their tint and stay bold, and a choice listed in the memo's `## Answers` record (written by the desk) keeps a faint marker. They stay clickable.
  - **Choice bar:** on a memo with choices, a bar at the bottom of the preview always shows how many open questions have a pick ("2 of 6 answered"), where a click goes (the owner chat's title) and that chat's agent state (idle, working…). Below it, every line of the message box: picks with an **×** to unpick and a click that scrolls to their choice (opening the folds around it), lines typed in the chat in muted italics; past about five rows the list scrolls. Buttons: **Take ★ (n)** picks the recommended choice of each open question that has no pick yet; **Copy** copies the picks as the desk writes them (`Answers to [[name]]:` and one `> answer` per pick); **Go to chat** opens that chat with the cursor at the end of its message box; **Send** sends the whole message box to the chat, as you would there, and empties it. Send is off while the chat's agent is working, since a message from you would interrupt its turn. Attachments in the chat's message box are not sent and stay there.
  - **Footnotes:** `phrase[^id]` or `[exact phrase][^id]` in the text, with `[^id]: the note` on a line of its own (more of the note on lines indented four spaces), read as the slip-box desk reads them. The definitions leave the text, and each reference becomes a phrase with a dotted underline back to the start of its clause (or just the bracketed phrase), or a small raised number when no phrase is left. On web and desktop a click opens the note in a small card under the phrase; a phrase inside a note adds its note below in the same column (clicking it again closes it), a click outside closes every note, Esc closes the last one and a note's × closes it and those below. On iOS and Android the references show as `phrase[1]` with the notes as a numbered list at the end. Embedded slip cards open their own notes; a `#Heading` or `#L` embed, or one cut short, brings the notes it uses from the rest of its slip. Captures, files in `attachments/` and `kind: manual` notes keep `[^id]` as written. Choices in the same memo work as before. Nothing runs while no note is open.
  - **No running owner chat** (archived, run outside Paseo, or no `owner:`): the bar says so, picks are kept with the tab for **Copy**, and there is no Go to chat or Send. On iOS and Android choices stay plain links.
- **Quick capture (`/slip` and Command Center -> New slip):** Run `/slip [kind:] <title or note>` in any chat to save a new dated slip (for example `/slip ask: Should retries back off exponentially?`) and append a confirmation card to the timeline with a link to open the file, copy `[[name]]`, or insert it into the composer. Run `/slip` with no arguments, or choose **New slip** from the Command Center, to open the full form with kind picker, emoji, `about` folder, and Markdown body.

## How it works

The plugin reads the slip-box folder on demand and caches parsed notes by file modification time and size, with no background watchers or polling while idle. File panel edits and settle actions write through Paseo's conflict-safe file handle and warn before overwriting external changes.

## Setup

Requires Paseo `>=0.17.0`.

Configure the folder in **Settings -> Plugins -> Slip-box**, or leave it empty to auto-detect in this order on the daemon host:

1. The **Slip-box folder** plugin setting.
2. The `SLIPBOX_DIR` environment variable.
3. The first box path in `~/.config/slipbox-desk/settings.json`.

That folder is the one search and `/slip` use. The Slip file panel also knows every other box listed in `~/.config/slipbox-desk/settings.json`: a file opened from any of them resolves its `[[wiki]]` links, embeds, and backlinks inside its own box.

If the folder contains a `memos/` subdirectory, the plugin scans `memos/` plus optionally `captures/`, `scraps/`, and `efforts/` (skipping `mocks/`, `attachments/`, `node_modules/`, and dot-folders such as `.revisions/` and `.git/`), and `/slip` writes new memos into `memos/` and `capture:` notes into `captures/`. Otherwise it scans and writes Markdown files directly inside the configured folder.

## Settings

- **Slip-box folder:** Absolute path (or `~/...`) on the daemon host. Empty enables automatic detection.
- **Include captures:** Include notes under `captures/` in attachment search results (on by default).
- **Include scraps and efforts:** Include notes under `scraps/` and `efforts/` in attachment search results (on by default).
- **Include settled slips:** Include slips whose front matter sets `settled:` in attachment search results (on by default; open memos still rank first).

## Data and limits

- Reads Markdown files (up to 2 MiB each) from the configured slip-box folder on the daemon host when searching, opening a Markdown file in the Slip panel, or checking plugin settings.
- Writes to files only when you explicitly settle, reopen, save edits in the Slip panel, or create a slip via `/slip` or **New slip**.
- Never overwrites an existing filename when creating a slip; collisions get numeric suffixes (`-2`, `-3`, ...).
- Does not watch the filesystem or run background timers while idle (the Slip file panel watches only the open file while its tab is mounted).
