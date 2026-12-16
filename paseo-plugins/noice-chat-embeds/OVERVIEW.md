Shows inline file previews when an assistant writes an Obsidian-style embed such as `![[src/app.ts#L40-80]]`. The embed text is replaced by a compact card (tinted by kind for slip-box slips, below) that keeps the original spelling, shows the requested line range, and loads a bounded preview. A preview taller than its folded height gets a **▾ More** toggle in the header (also a tap on the faded bottom edge) that expands it to scroll, and **▴ Less** to fold it back; the preview text itself is not a tap target, so it can be selected and copied. The file link opens the normal Paseo file panel on the side.

Only complete embeds in assistant messages are converted. Fenced code blocks, inline code, and half-typed embeds stay as the assistant wrote them. Relative paths are looked up in the slip boxes first (below), then resolve from the chat's working directory. Missing, unreadable, binary, and oversized requests show a muted error instead of breaking the message.

## Embed syntax

The syntax is the same as omp's md-embed extension (drawn in Tern by the `md-embed` Tern plugin), so one instruction to agents works in both:

- `![[/abs/file.md]]` or `![[~/file.md]]`: the whole file. A Markdown file drops its front matter.
- `![[file#L10-L42]]`, `#L10-42` or `#L10`: those lines, `L` in any case.
- `![[file.md#Some heading]]`: that heading's section, from below the heading up to the next heading of its level or higher. The heading text matches in any case; headings inside fenced code don't count.
- `|Label` after any of the above, as in `![[file.md#Plan|The plan]]`: the card header shows the label instead of the original text.
- `[[file.md#Plan]]` without the `!`: a plain Markdown link, labelled with the file name and fragment or the `|Label`, which opens in the file panel. Only targets that look like files are linked: a `/` or `~/` path, a path with an extension, or a path found in a slip box (below), so `[[Page Name]]` otherwise stays text.

Markdown files (`.md`, `.markdown`) preview as formatted Markdown and may live in any folder. Every other file previews as monospace text and must be inside the chat's working directory or a slip box: absolute and `~/` paths are accepted only when they resolve there, and a symlink inside those folders can't point outside them. A `.md` symlink may point anywhere, as long as its target is also Markdown.

An embedded Markdown file whose front matter has a non-empty `settled:` field (a settled slip-box slip) starts folded to a muted one-line card showing its label, line range and a `▸ settled` tag. Clicking anywhere on the folded card opens it; clicking `▾ settled` folds it again.

Embeds inside an embedded Markdown file show as cards inside its card, as in omp's md-embed: two files deep, after which embeds show as plain links. A file embedded inside itself, at any depth, shows "Already embedded above." instead of repeating. Wiki links inside an embedded file are linked too. Paths in an embedded file resolve the same way as in the reply, except that a slip-box name is looked up in the embedded file's own box first (below); they never resolve from the embedded file's own folder.

The plugin is enabled by default, and one switch covers every embed kind below, colour swatches included. Use **⌘K → Toggle file embeds** (or Ctrl+K on Windows and Linux) for a quick switch. The same setting is available at **Settings → Plugins → noice-chat-embeds → File embeds**. Turning it off leaves native Paseo message rendering untouched. Opening Paseo tab links in place (last section) has its own switch next to it.

## Slip kinds

An embedded slip-box slip shows its kind the way the slip-box desk does. Its header starts with the kind in small capitals (`ASK`, `PROPOSAL`, `TRACK`…), and the card leans toward the desk's colour for that kind: the background 11% of the way, the outline 45%. The slip's `emoji:` sits over the card's top-right corner, and the open-on-the-side button moves left to make room for it. Colours are mixed from the theme's own, so the same kinds read on dark and light themes.

- The kind is read as the desk reads it: anything in a box's `scraps/` is a scrap; inside an effort (a box's `efforts/<effort>/` or a project's `.scratch/<effort>/`) `map.md` is a map, files under `issues/` are tickets and the rest research; otherwise the front matter's `kind:`, and without one, files in `captures/` are captures and in `memos/` or `mocks/` notes. Files in a box's `attachments/`, and Markdown files outside any box without `kind:`, are no slips and keep the plain card.
- Colours: ask `#6f9fd4`, get `#00a5e4`, promise `#facc15`, proposal `#3d64f5`, read `#4a505c`, track `#4cc38a`, capture `#e07fb6`, manual `#fff59d`, scrap `#c98f5c`, map `#4da3ff`, ticket `#6fd43f`, research `#d97cf2`, copied from the desk's stylesheet. Recolouring a kind on the desk needs the same edit here.
- A note, a kind without a colour, and a settled slip keep the plain card; their kind word is muted. A settled slip's emoji is dimmed.
- Nested embeds each show their own kind.
- A part of a slip (`#Heading`, `#L10-L42`) shows its file's kind; a line range that ends inside the front matter reads none of it.

## Settling memos

A memo, any Markdown file in a slip box's `memos/` folder (its own box's, not a box nested in it), can be settled or reopened from its card. Captures, scraps, effort files, mocks, attachments and files outside the boxes get none of this, and nothing else is ever written.

- **Header buttons**, shown while the mouse is over the card (always on iOS and Android): **✓ Settle** on an open memo, with a **▾** next to it that opens the menu below; **↺ Reopen** on a settled one, folded or open. While the change is written the button reads "Settling…" or "Reopening…".
- **Right click** anywhere on a memo's card (desktop and web app) opens a small menu: **Settle**, **Save & settle** and **Open on the side** on an open memo; **Reopen** and **Open on the side** on a settled one. A right click on a link, or with text selected, keeps the browser's own menu; on a memo embedded inside another memo, the inner one's menu opens. A click outside, a right click outside, or Escape closes it.
- **Settle** adds `settled: <today>` (the daemon host's local date) and `settled_by: stefan via paseo` to the memo's front matter; **Save & settle** also adds `settled_as: saved`; **Reopen** removes all three. The other fields, their order, comments and the body stay as written. The file is read and written back at the moment of the click, so an edit made since the card was drawn is kept.
- Afterwards every card of that file in the chats this window shows reads it again, nested ones included, keeping their last text until the new one arrives: a settled memo folds to its one-line settled card, a reopened one opens. Cards in other windows or on other devices catch up when they are next drawn.
- A memo that is gone, or a write that fails, shows an error toast and leaves the card as it was.

This writes the same three fields as the slip-box desk and the `slipbox` plugin's Slip panel; the front-matter edit is a copy of the Slip panel's, since plugins can't import each other.

## Folds

An embedded Markdown file can hold folds, written as the slip-box desk reads them: `<details>` (or `<details open>`), then `<summary>The line you click</summary>` as the first non-blank line after it (or on the `<details>` line itself), then the body, then `</details>`, each tag on a line of its own, at most three spaces in, outside fenced code. Tags pair as nested; a tag without its partner stays text as written. A fold shows as one line, a small muted ▸ and its summary (inline Markdown; "Details" when there is none). A click opens its body behind a thin rule on the left and turns the ▸ into ▾; another click closes it. A fold written `<details open>` starts open. A fold's body can hold embeds and further folds. What you opened stays open when the chat scrolls the card away and back. A link inside a summary opens the link and leaves the fold as it is.

Limits:

- A fold in the reply's own text, outside an embed, stays as Paseo draws it: a bold line with its text open.
- A fold indented more than three spaces (into a list item) stays open, as Paseo draws it; cutting the text there would break the list around it.
- A fold opened inside a card that is still short (**▾ More** not pressed) can push its text under the card's fade; **▾ More** shows it.
- The same file embedded twice in one chat shares its open folds, as it shares **▾ More**.

## Footnotes

Footnotes are written as the slip-box desk reads them: `phrase[^id]` or `[exact phrase][^id]` in the text, and `[^id]: the note` on a line of its own, more of the note on lines indented four spaces (any Markdown: links, code, lists, further `[^id]` references). Paseo's own Markdown has no footnotes: it shows a `[^id]: …` line as written, and hides a one-word `[^id]: word` line altogether.

In an embedded Markdown file, and in a finished reply's own text, the definitions leave the text and each reference becomes a phrase with a dotted underline in the text's own colour. A bare `phrase[^id]` underlines back to the start of its clause: after punctuation and a space, a spaced dash, `(`, a link or the previous reference. `[exact phrase][^id]` underlines just that phrase. With no phrase left (`[link](url)[^id]`, `[^a][^b]`), the reference shows as a small raised number. A reference to a note the file doesn't define shows its phrase faint and italic and opens nothing; a bare one stays as written. References inside code, link targets and escaped `\[^id]` stay as written.

- **Desktop and web app:** a click on a phrase opens its note in a small card right under it (above it when there's no room below), and the phrase takes the accent colour while its note is open. A phrase inside a note adds its note below in the same column; clicking it again closes that note, and another phrase in the same note replaces the notes below. A click anywhere outside the column closes every note, Esc closes the last one, and a note's × closes it and the ones below it. While notes are open, a click on another phrase in the text first closes the column; a second click opens the new one.
- **iOS and Android:** plugins can't take a link's tap there, so references show numbered, `phrase[1]`, and the notes used follow at the end under a rule as a numbered list, notes inside notes included.
- **`#Heading` and `#L` embeds, and files cut short:** the notes a part uses come with it from the rest of the file, nested ones too.
- **Nested embeds:** each embedded file opens its own notes, even when the outer file uses the same ids.
- **Left as written:** files in a `captures/` or `attachments/` folder, and files whose front matter says `kind: capture` or `kind: manual`; replies while they stream.

Footnotes follow the main **Enable file embeds** switch. Nothing runs while no note is open: each text with notes listens for clicks on its own links, and Esc is listened for only while a note is open.

## Slip boxes

The slip boxes are the folders the slip-box desk lists in `~/.config/slipbox-desk/settings.json`, under `boxes[].path` (a leading `~` is the home folder). The plugin has no setting of its own for them. The file is read again whenever it changes; a listed folder that doesn't exist is skipped, and a missing or broken file means no boxes. A box may be a dot-folder such as `<project>/.slipbox`.

- A path that does not start with `/` or `~/` is read as the end of a path inside a box, in embeds and wiki links alike. It finds the one file whose path, counted from its box folder, is that path or ends with it, whole folder and file names only; with no extension `.md` is added. So `![[2026-11-18-note]]` finds `2026-11-18-note.md` in any subfolder, `![[shot.png]]` finds `shot.png`, and `![[efforts/slip-box/map]]` or `![[slip-box/map]]` finds `efforts/slip-box/map.md` even when other efforts have their own `map.md`; `![[map]]` never finds `roadmap.md`. `#L10-L42`, `#Heading` and `|Label` work as above. So a link keeps working when its file, or a folder above it, moves (say `efforts/` into `trash/`), as long as the part written stays the same and matches one file.
- Boxes are searched in order, and the first step that finds the name answers: (1) the box holding the Markdown file the embed or link sits in, for embeds inside an embedded file; (2) the box holding the chat's working directory; (3) every box. A file belongs to the box folder nearest above it.
- With several matches in that step the card shows a muted error naming them; with none anywhere the path resolves from the chat's working directory as before. Paths with a `.` or `..` part are not looked up in the boxes.
- Any file inside a box (pictures, HTML pages, Markdown) embeds from every chat, as files inside the chat's own folder do.
- Inside a box, dot-folders (`.git`, `.obsidian`) and `node_modules` are not searched, and symlinked folders are not followed.

The box folders are read afresh on each lookup, with no cache and no watcher: a new or moved file resolves at once, and nothing runs while idle. Each card or reply with such paths reads the boxes it needs once. Wiki links to such paths are linked once the reply finishes; until the lookup answers, only those with an extension are linked, to the path as written.

## Images

`![[shot.webp]]` (also png, jpg, gif, avif, svg) shows the picture, fitted to the card width and at
most 240 px tall; a taller picture enlarges to the window height on tap. The header row shows the
original text in small faint monospace and, fainter still at the right, the pixel and file size;
both brighten while the mouse is over the card. Files over 4 MB show an error instead. SVG needs
the desktop or web app; the phone app shows a one-line note.

## HTML pages

`![[report.html]]` shows a "▸ Show page" toggle at the right of its header row. The page loads only when shown and unloads when
hidden, so an animated page costs nothing while folded. It runs in an iframe sandboxed to scripts
only: it cannot reach Paseo, its storage or your session, and cannot open popups or navigate the
app. Pages are loaded as a single file, so relative links to its own CSS, scripts or images don't
resolve; inline them. The phone app shows a one-line note instead.

## GitHub links

`#123` (two digits or more) becomes a link to issue or PR 123 of the chat folder's GitHub
repository (its `origin` remote; GitHub forwards `/issues/123` to the PR when it is one). Inline
code, code blocks, existing links and `abc#12` stay as written; folders without a GitHub remote
keep plain text. Links appear once the reply finishes streaming.

## Broken choices

A `noice-chat-choices` choice whose answer holds a `<` or `>`, such as `[label](<@a -> b>)`, would
show as raw text: Markdown ends the link target at the first `>`. Those are escaped (`-\>`) so the
choice renders and its prompt reads as written. A target ends at its first `>)` on the line; code
blocks and inline code stay as written. Only replies with such a choice leave Paseo's own rendering.

## Colour swatches

A hex colour, `#rgb`, `#rrggbb` or `#rrggbbaa` in any case, gets a small rounded square of that
colour just before it, from the baseline to about cap height, with a grey hairline so `#000` shows
on dark themes and `#fff` on light ones; alpha shows as see-through. In inline code the square sits
just before the code span (one per colour in the span). The hex text is untouched, and selecting
and copying gives the text without the square. Clicking a square shows the colour enlarged.

- A hex counts only as a whole token: not after a letter, digit, `/`, `?`, `=`, `&`, `%` or `\`,
  and not followed by more letters, so `page#abc`, `example.com/#fff`, `&#123;` and `#58F2871`
  stay plain. Text inside a Markdown link and fenced code blocks is left alone.
- A hex of digits only (`#000`, `#123`) counts only inside inline code. In prose it stays a GitHub
  issue number (see above), so `#000` gets a swatch as `` `#000` `` and an issue link as #000.
- In table cells the square can't be clicked to enlarge: Paseo makes images in tables
  non-clickable.
- Swatches show once the reply finishes, like issue links. Desktop and web app only: the phone app
  drops SVG images from messages, so phones show plain hexes.
- A square can end one line while its hex starts the next.
- On Paseo 0.17.5 and later, transformed replies (embeds, issue links, swatches, formulas) preserve
  Paseo's turn footer (duration/stats, Copy, and Fork). Older Paseo versions dropped the turn footer
  on plugin-replaced assistant rows.

## SVG code blocks

Off by default: turn on **Render SVG code blocks** in the plugin's settings (the main switch still
turns everything off). A complete ```` ```svg ```` block in a finished reply is drawn as a picture in
the same card style, with the size in the header and a **Code** toggle that shows the source as a
normal code block (with its copy button) and back. While the reply streams, or if the block never
closes, it stays code. CSS variables such as `var(--fg)`, `var(--muted)`, `var(--accent)`,
`var(--error)`, `var(--warning)`, `var(--success)`, `var(--border)` and `var(--bg)` take the
current Paseo theme's colours, so diagrams follow dark and light themes; an unknown variable uses
its fallback, else the text colour. The picture is drawn as an image, so scripts and external
files never load. An incomplete SVG, one without a size or viewBox, one over 256 KB, or one the
browser can't draw stays a code block with a muted note. The phone app keeps the code block.

## LaTeX math

On by default (**Render LaTeX math** in the plugin's settings; the main switch still turns
everything off). Paseo's own Markdown draws TeX as text and eats the backslash before
punctuation (`\;`, `\$`, `\{`), so `$$2000 \times \$6.42$$` used to show as `$$2000 \times $6.42$$`.
In a finished reply this plugin draws formulas with KaTeX as MathML, in the system's maths font
(Cambria Math on Windows) and the text colour:

- `$$…$$` or `\[…\]` starting a line and ending on it or a later line of the same paragraph: a
  display formula on its own line, scrolling sideways when wider than the reply.
- `$…$` and `\(…\)` in a sentence: an inline formula. `$$…$$` inside a sentence is inline too, in
  display style.
- A `$` opens a formula only when a non-space follows it, and closes one only after a non-space
  and before anything but a letter, digit or `$` (Pandoc's rule, stricter at the end), so prices
  (`$5 and $6`, `$5-$10`) and `$HOME/$PATH` stay text. `\$` stays a dollar.
- Fenced code, inline code and Markdown links are left alone, as is TeX containing a backtick.
- TeX KaTeX can't parse shows its source in red, with the error on hover.
- While the reply streams, TeX shows as Paseo draws it; it turns into formulas once the reply ends.
  Desktop and web app only; phones keep the text.
- Copying a formula gives MathML's text, not the TeX.
- On Paseo 0.17.5 and later, a reply with a formula preserves Paseo's turn footer (older Paseo
  versions dropped it on transformed replies).

How: the transformer moves each formula into an inline code span (which Markdown keeps verbatim)
led by an invisible marker; the Markdown row then fills those spans with KaTeX's MathML. Paseo's
Markdown can draw after the row mounts, so each row with a formula observes its own nodes and
redraws marked spans; the observer fires only when that row changes, never while idle.

## Chat embeds

`![[https://app.paseo.sh/h/<serverId>/agent/<agentId>]]` on a line of its own becomes a read-only
card of that chat: its title, its state (working, needs permission, error, or how long ago its last
message was) and the end of its last three messages in a fixed 240 px window, older text fading out
at the top, so a question it asked is readable without opening it. The window does not scroll, so
the mouse wheel always scrolls the chat around it, and the card has the same height while loading as
when loaded, so the chat doesn't shift. Clicking the card opens the chat; links inside the card work
as links. The same embed inside a sentence is written back as the plain link, and a plain link is
never turned into a card.

- The card is a snapshot. It does not follow the chat while you look at it. A card that scrolls back
  into view within 30 seconds shows the same snapshot; later it takes a new one. Cards showing the
  same chat share one fetch.
- An archived, unknown or unreachable chat shows the plain link instead.
- A card can appear while the reply is still streaming; the rest of the reply keeps streaming below.
- Drawing a card reads the newest 20 timeline entries of that chat from the host, and up to 80 more
  when tool calls crowd out the messages. Paseo loads a chat that is not in memory to answer, the
  same as when its tab is opened.
- Through app.paseo.sh a card filled in about 0.15 s after its frame appeared when switching tabs,
  and about 0.8 s after the chat text on a fresh page load.

Clicking the card switches tabs through a short "Opening chat" plugin screen. On iOS and Android the
cards use only cross-platform parts but have not been tried.

## Paseo tab links

Agents often link to another Paseo chat tab as `https://app.paseo.sh/h/<serverId>/agent/<agentId>`.
Paseo opens such a link in the browser. With **Open Paseo tab links in place** on, a plain click
switches to that tab in the Paseo window you are already in, through the same short "Opening chat"
screen as the cards, and no browser opens. The switch is on by default and independent of the file
embeds switch. Turned off, the plugin removes its click listener at once, with no refresh, and links
behave as native Paseo.

Only that exact link form is handled, with or without a trailing slash. Every other link, including
other `app.paseo.sh` paths and links with a query or `#` part, behaves as before. Ctrl, Cmd, Shift
and Alt clicks and middle clicks are not touched either. It works in the desktop and web apps: the
plugin watches clicks on the page, which the iOS and Android apps do not have, so links there behave
as before. The link's server ID is passed to Paseo's navigation; when the link targets another host and the
client supports `focusHost` (Paseo 0.17.1+), `focusHost: true` is passed so the sidebar switches to
the destination host, while same-host clicks omit `focusHost` to preserve sidebar filters (not
tested with a second host).

This was the separate plugin `noice-chat-go-to-agent-links` (earlier `agent-links`) until
2026-10-29. It had no saved settings.

Checked 2026-10-29 in the web app (app.paseo.sh) against the local daemon: with the switch on, a
plain click on an agent link switched to that tab in the same browser tab; switched off live, the
same click opened a new browser page and the chat stayed put; switched back on, the click worked in
place again, all without a refresh. The agent card in the same message rendered throughout. Clicking
one in the desktop app was reported to work with the earlier plugin.

## Screenshots

These verifier screenshots are saved under `screenshots/`:

- `screenshots/desktop-collapsed.webp`
- `screenshots/desktop-expanded.webp`
- `screenshots/desktop-error.webp`
- `screenshots/desktop-off.webp`
- `screenshots/phone-collapsed.webp`
- `screenshots/phone-expanded.webp`
- `screenshots/diff-plus-embed.webp`
- `screenshots/image-folded.webp`
- `screenshots/image-enlarged.webp`
- `screenshots/svg.webp`
- `screenshots/html-hidden.webp`
- `screenshots/html-shown.webp`
- `screenshots/pr-links.webp`
- `screenshots/phone-media.webp`
- `screenshots/svg-picture.webp`
- `screenshots/svg-code.webp`
- `screenshots/svg-light.webp`
- `screenshots/svg-off.webp`
- `screenshots/svg-phone.webp`
- `screenshots/link-click-before.webp`
- `screenshots/link-click-in-place.webp`
- `screenshots/link-settings.webp`
- `screenshots/link-click-off.webp`
- `screenshots/agent-card-with-links.webp`
- `screenshots/hex-swatch-light.webp`
- `screenshots/hex-swatch-dark.webp`
- `screenshots/hex-swatch-blocks.webp`
- `screenshots/hex-swatch-phone.webp`
- `screenshots/hex-swatch-table-dark.webp`
- `screenshots/hex-swatch-table-light.webp`
