# Side agent

Create a visible child of the current Paseo agent:

```text
/side [task]          use the configured default (initially fork)
/side --fork [task]   force curated Paseo chat history
/side --full [task]   force complete OMP memory through the last completed turn
```

An existing agent is required; the task is optional. Without a task, the title is
`Side: <parent title>` (shortened). With a task, the title uses its first words.
The child gets the parent's
provider/model, mode, thinking option (including the provider's active default), feature values, and working directory.
It appears in the parent's sub-agents strip. Shared cwd means shared files, not
an isolated worktree. **`/side` sends no finish message into the parent:** check the
side agent's tab. For a child that reports back, use `/tangent` (below).

The old session-file-pointer prompt mode has been removed entirely.

## Choosing context

### Fork — default, cheaper, all providers

This is Paseo's own **Fork in a new tab** context: the server calls the installed
SDK's `buildAgentForkContext(parentId)` and attaches its text attachment with
`contextKind: "chat_history"` to `agents.create({ attachments })`. With a task,
the initial prompt is a short parent/side-task note plus your task. Without one,
the attachment rides on this note: “You are a side agent forked from Paseo chat
<id>. The attached chat history belongs to the parent. Wait for the user's
instructions; reply only: Ready.” The child acknowledges, then waits for you.

The attachment contains curated user/assistant messages and tool-call summaries,
not raw tool outputs, private reasoning, or native provider session state. It is
capped at **100,000 characters**, retaining the newest history when truncated.
It can include an in-progress parent's current visible messages. Facts that
exist only in a tool's output are not available in this mode.

### Full — OMP only, real session memory

The server refreshes the parent and obtains its native session file from
`persistence.nativeHandle`. It opens that file read-only, reads a bounded byte
snapshot, discards any unterminated final JSONL line, and validates the records.
The copy stops at the latest assistant message with terminal `stopReason`
`stop`/`length` and no tool-call blocks. **The entire current unfinished turn is
excluded**, including its user message, tool requests, and partial response.
If there is no completed turn, the command refuses and recommends `--fork`.

A new timestamp/UUID filename and session-header ID are created alongside the
parent's `.jsonl`. Entry/tool-call IDs remain unchanged. The new header records
the parent session and preserves its prompt-cache key, matching OMP's native fork
convention. The sibling artifact directory is copied recursively, so relative
`artifact://` and `agent://` references have an independent artifact root. Symlinked
artifacts are refused. Absolute paths embedded in historical text are not
rewritten; existing OMP compaction is not undone.

After the completed-turn cut, the copy gets one OMP `custom_message` entry with
`customType: "side-fork"`, `display: true`, and `attribution: "agent"`.
Its fresh entry ID links through `parentId` to the copied completed assistant
entry. Its content is:

> You are a side agent forked from Paseo chat <id> (<parent title>). The conversation above belongs to the parent; earlier tasks are not yours. Work only on what the user asks next.

OMP replays this entry into model context on resume without starting a turn.
Paseo shows it as a **collapsed, expandable synthetic tool row** before the next
user message. The UI humanizes `side-fork` to **Side fork**; expanding it reveals
the note text. This is context metadata, not an executed tool or model turn.
The imported turn's “Worked for” footer may include the note timestamp even
though the child remains idle with `LastUsage: null`. Resume behavior was proven
against the authoritative `~/.local/bin/omp` binary (18.11.0).

Paseo imports the copied file as a new OMP agent with the
`paseo.parent-agent-id` label and applies the parent's current runtime settings.
With a task, it sends **only the task text**, without a duplicated fork note.
**Without a task it sends nothing at all**: the imported child opens idle with
no new user/assistant message or model turn, but with the visible side-context
entry ready for the first prompt. The parent is never resumed or written by
this operation. Full mode inherits native conversation/tool-output memory,
not just a transcript attachment; long histories can be slower and more costly.
Earlier parent instructions are also inherited and can affect the child's reply.

A raw mid-tool copy was tested and rejected: it could replay the parent's pending
command. The completed-turn boundary above was then proven to exclude that
command while the parent continued running normally.

## Default mode setting

Open **Settings → Host → Plugins → Side agent → Default mode**. Choices are
**Fork — curated chat history** and **Full — complete OMP memory**. This is a
persisted host setting, initially `fork`, shared by clients connected to that
host. Explicit `--fork` or `--full` wins over the setting. The live test changed
it to full, verified persistence and overrides, then restored it to fork.

## Desktop, web, and phone

On wide web/desktop layouts, the submitting chat's pane is captured. An existing
pane to its right is reused. Otherwise, a single-pane layout invokes Paseo's own
**Split pane right** menu action. Repeated submissions add tabs to that right
pane, not a third pane. With multiple existing panes and no right-hand target,
normal opening is used rather than creating another pane. Placement failures
also fall back to normal opening without losing the child.

Phone/native uses public host `navigation.openAgent`, without DOM or split
operations. Slash callbacks expose `openScreen`, not navigation directly, so a
transient registered screen obtains that public navigation API and immediately
opens the child. Old clients without the API show an explanation; the child is
still accessible through the parent's sub-agents strip.

All DOM/pointer code is gated by `Platform.OS === "web"`. It depends on Paseo's
`workspace-pane-*`, `workspace-tab-*`, and split-menu test IDs. UI changes,
custom layouts, or layout changes during startup can break best-effort placement.
Electron and native iOS/Android devices were not directly exercised; headless
Chromium proves the web implementation, not those device integrations.

## Why `/side`, not `//side`?

The plugin first attempts `name: "/side"`, which would match `//side`. Current
Paseo rejects it because contribution names must match `/^[a-z][a-z0-9-]*$/`.
Only that specific registration error enables the fallback `name: "side"`.
Thus `/side` is the working command; `//side` is not intercepted or rewritten.
The autocomplete description is “Side agent with parent context · --fork / --full”,
so both flags are visible in the list row as well as the argument hint.
The separate `noice-omp-slash-aliases` plugin is untouched; `/omfg` and `/queue`
remain independent (its optional `/tan` toggle is off by default). There are no global composer hooks.

## `/tangent` (and `/tan`): background subagent that reports back

```text
/tangent <task>
/tan <task>
/tangent --image [task]   (or -i): open the Tangent screen to add images
```

Creates a child the same way `/side` does, but always picks the mode itself:
**Full for OMP parents, Fork for every other provider** (the default-mode
setting is ignored). Same provider/model, mode, thinking, features, cwd and
parent link, so it sits in the parent's sub-agents strip. The title is
`Tangent: <task>` (shortened). Its context note (the `side-fork` entry in Full
mode, the first prompt in Fork mode) says it is the parent's **tangent
subagent**: the history belongs to the parent, its only job is the task, it
should call `report_to_parent` once when done and may call `tangent_progress`
while working (below), and without that tool its final reply is handed back.

Nothing moves: no pane, no navigation. Without a task the command refuses with
an error toast on the native apps; on web and desktop it opens the Tangent
screen (below) instead.

When the child's turn ends, the server sends one message into the parent:

```text
Tangent "<title>" finished (<duration>):

<the child's final reply, in full>

Open the tangent: <app base URL>/h/<server id>/agent/<child id>
```

The answer is the tangent's `report_to_parent` call if it made one (below),
otherwise its final reply: the assistant text after the turn's last tool call.
A failed turn is reported with its error, a stopped one as "was stopped", and a child
archived mid-turn as "was archived"; those reports carry no partial text, even
after a `report_to_parent` call.
The link uses `app.baseUrl` from the daemon's `config.json`, or a `paseo://`
deep link when that is unset.

Delivery never interrupts the parent:

- **OMP parents** get the report as `/follow-up <report>`. OMP queues it behind
  a running reply; an idle parent starts a turn with it at once. Paseo echoes
  the raw `/follow-up …` send into the timeline as soon as it is queued, and OMP
  shows the report again when it delivers it; a client timeline transformer
  hides the echo, so the report appears once, after the reply it waited for.
- **Other providers** get it directly when idle. A running parent's reports are
  held until its turn ends, then sent as one message (several reports are joined
  with `---`), because a second send would interrupt the turn the first started.
- A parent that is archived or gone gets nothing; the server logs the drop.

In the parent chat each tangent shows in **two places**. The dashes mark what
only the tangent saw:

- **Where `/tangent` was sent**: your words in a transparent bubble with a
  dashed outline, on your side (Paseo's bubble shape; the text is the host's
  `StreamedText`, so it follows your content font and size). Only the tangent
  sees these words, never the main agent. A task over 20,000 characters is cut
  there with `…`. Images sent with it show as a muted `1 image` / `2 images`
  line inside the bubble (the count alone when there was no task). Under the
  bubble, one muted status line:
  - while it runs: `tangent · running 0:42` (counted in the app, once a second)
    and a peek: its latest `tangent_progress` note, or, before its first note,
    its newest tool call, name and what it works on (`bash · sleep 120`,
    `read · src/app.ts`);
  - once it ends: `done in 1m 50s · answered below`, `failed after 12s · error
    below` in red, `stopped after 17s`, `archived after 3s`.

  One click on the line opens the tangent's tab (through the plugin's `open`
  screen, on the host named in the link).
- **Where the report message arrives** (after the reply it waited for, right
  before the parent reacts to it): the answer, drawn like an agent reply, with
  no dashes, since the main agent reads it. A small `↳ tangent · <title>` line
  sits above it, then the answer as Markdown (Paseo's own renderer). A failed
  tangent shows its error in red; a stopped or archived one only the header
  line (`stopped after 17s, before it answered`). The footer holds Copy (the
  answer or error), Open the tangent, and `Tangent worked for 1m 50s`.

The server writes the first part into the parent's timeline as a plugin item
(`tangent-<child id>`, kind `tangent-row`): when the child is launched, again
on each tool call it starts (from a subscription to the child's timeline), and
once more with how it ended just before the report is sent. That last write
happens only while the parent's timeline still holds the row (its epoch, also
kept in the child's `side-agent.tangent-row` label, is the parent's current
one); otherwise the write would add the row at the end of the chat. Your words
are also kept in the child's `side-agent.tangent-task` label, so a plugin
reload keeps the bubble. The answer is the report message itself, drawn by a
client transformer; the parent model still receives the plain report text.

### Images: the Tangent screen (web and desktop)

Paseo's composer refuses attachments on plugin slash commands ("Remove
attachments to run /tangent."), so images go through the plugin's own
**Tangent** screen. Three ways open it for the chat you are in, never touching
plain `/tangent <task>`, which still launches at once:

- `/tangent --image [task]` or `/tan -i [task]`: the task is prefilled;
- `/tangent` or `/tan` alone, on web and desktop;
- **Command Center → Tangent with images**.

The screen holds a task field and a row of thumbnails, each with `×` to remove
it. Images come from the `+` tile (the browser's file dialog, several at once),
from pasting (Ctrl/⌘+V, e.g. a screenshot) while the screen or nothing else has
focus, or from dropping files onto the screen. Ctrl/⌘+Enter or **Start
tangent** launches it; the app then returns to the chat. **Cancel** returns
without launching. Errors (a refused file, a failed launch) show in red.

Limits, checked on the screen and again by the server's RPC schema: PNG, JPEG,
WebP or GIF; up to 10 images, 8 MB each, 12 MB together (sent as base64, a
third larger, inside one message that must stay well below Paseo's 32 MiB
WebSocket frame limit). Paseo then shrinks any image over 2000 px or 4.5 MiB
before the provider sees it.

The images go with the tangent's first prompt in Fork mode, and with the task
message in Full mode. A task is optional with images: the title becomes
`Tangent: 1 image` / `Tangent: 2 images`, and the tangent is told "See the
attached image(s)." as its task. Only the count is kept (child label
`side-agent.tangent-images`, and the row); the images themselves live only in
the tangent's own chat.

Paseo's native iOS and Android apps don't give plugins an image picker, so
there the screen only says so, with a **Back** button to the chat.

### Tangent tools: `report_to_parent` and `tangent_progress`

The plugin gives these two tools to tangents only: an `addHook("agent.open.before")`
hook attaches them to any agent whose `side-agent.tangent` label is `pending`
(Paseo 0.14 plugin agent tools; they run in this plugin's server process).
OMP sees them as `report_to_parent` / `tangent_progress`, Codex as
`paseo.report_to_parent` / `paseo.tangent_progress`; both were exercised live.

- **`report_to_parent { summary, result, files? }`**: one-line summary, the
  answer in Markdown, absolute paths of created or changed files. It does not
  send anything yet: the report goes out when the turn ends, as above, with
  `<summary>\n\n<result>\n\nFiles:\n- \`<path>\`` as the answer, which is the
  text the parent model reads and the drawn answer shows. Text the tangent writes after the
  call is ignored. **A later call in the same turn replaces the earlier one**;
  a call after the tangent has reported (label no longer `pending`) is rejected
  with an error and changes nothing.
- **`tangent_progress { note }`**: the running row shows the note (whitespace
  collapsed to one line) instead of tool calls, until the next note. Its own
  tool call never shows as a peek. Rejected once the tangent has settled.

The `report_to_parent` call is kept in plugin memory until the turn ends: a
plugin reload or daemon restart in between loses it, and that tangent is
reported with its final reply instead. A tangent that has reported keeps the
tools until its session next reopens; they only return the error then.
Tangents from before this change, and models that skip the call, get the
final-reply report.

Plugin rows live in the daemon's memory, not in the provider's history, so:

- **Daemon restart (while a tangent runs or after it ended):** the row with your
  words is gone and is not put back; the answer still draws from the report
  message, which carries the shortened title, not your full words. Only a
  message that entirely parses as reports in the format above, with links to
  `/h/<server>/agent/<id>`, is drawn as answers (several joined reports become
  one answer each); anything else keeps its normal bubble.
- **Plugin reload while a tangent runs:** the row stays and keeps counting, but
  its tool-call peek stops at the last step; when the tangent ends, the row
  shows how it ended as usual. A tangent that ends during the reload itself is
  reported before the plugin has its Paseo API (it gets one from its first RPC
  or lifecycle event): its row keeps saying running; its answer draws as usual.
- **Rows from before this look** (the whole report in the row) draw as the
  new row: the bubble shows the title, since they carry no task.
- **Chat display "Collapse turns"** (Paseo's default; Settings → Chat): the
  answer replaces the report message, and plugin rows never start a turn, so
  Paseo folds the bubble and the answer into the summary line of the turn
  around them once the agent has replied after them. Expanding that line shows
  them. "Full" and "Collapse tool calls" show them in place. A plugin can't keep
  the report as a turn start: transformers return plugin items only.

The parent runs a new turn on the report, like any message. Each tangent is
reported once. Its state lives in child labels (`side-agent.tangent`:
`pending` → `reported`, plus parent ID and start time), so a plugin reload or
daemon restart resumes watching: running tangents are watched again; ones that
ended while nothing watched are reported from their timeline, with the outcome
inferred (error status → failed, archived → archived, otherwise finished).
After a daemon restart, a tangent that was cut off mid-turn can therefore be
reported as finished with whatever text it had produced. Reports held for a busy
non-OMP parent are kept in memory only; after a reload they are re-sent from the
labels. A tangent waiting on a permission prompt is not reported until its turn
ends.

OMP parents on custom OMP-based providers (any provider ID other than `omp`) are
treated like other providers: Fork context and held delivery.

`/tan` is registered as a short alias for `/tangent` so OMP muscle memory launches a Paseo
tangent on every provider. It is separate from OMP's own `/tan` (routed by the
`noice-omp-slash-aliases` plugin, where it is off by default). OMP's live command list has
no `tangent` command for this one to shadow.

## Move tab to a new workspace (Command Center)

With a chat tab focused, **Command Center → Move tab to a new workspace** opens the
plugin's **Move tab** screen for that tab (the item is hidden when the focused tab is not
an agent). The screen has two fields, both prefilled:

- **Workspace name**: the tab's title. Empty uses the tab's title too.
- **Folder**: the tab's folder. `~` is expanded; the folder must exist.

**Move** creates a new workspace for that folder, then:

- **Same folder** (compared by real path): the agent is archived and its provider
  session is imported into the new workspace. Paseo answers that import by unarchiving
  the **same agent** there: same ID, title, history, settings and labels. If the import
  fails, the agent is reopened where it was.
- **Another folder**: Paseo refuses to import a session into a different folder than
  its own, so a new agent continues the chat there, built like a side agent but
  standalone (no parent link, not in any sub-agents strip), with the tab's title and
  the tab's provider/model, mode, thinking and features. OMP tabs get **Full** memory
  (provider ID `omp` only), with the copied session's header `cwd` set to the new folder
  and a `side-fork` note saying the chat moved and that paths in earlier messages name
  the old folder; nothing is sent, the new tab opens idle. Other providers get
  **Fork** context and the prompt to reply only "Ready." The old agent is archived once
  the new one exists. The full-memory copy stays in the old folder's OMP session directory.

A tab that is mid-turn is refused ("still working"), since archiving would stop the turn.
Any failure archives the new workspace again and shows the error in red on the screen.
On success the app opens the moved (or new) agent; **Cancel** goes back to the tab.

Checked live on Paseo 0.16.1 in the web app: an OMP tab moved within its folder kept its ID
and answered from its history; an OMP tab moved to another folder answered from its old
history and ran `pwd` in the new folder; a Codex tab did the same through the fork summary;
a missing folder showed the error and created nothing. Seen twice, right after an OMP move
in the same page: the first reply only showed after a page refresh; the moved agent opened
later streamed normally.

## Files and operation

- Fork mode creates only the normal Paseo/OMP child session.
- Full mode additionally creates `<timestamp>_<new-uuid>.jsonl` in the parent's
  session directory and, if present, a same-stem artifact directory. These are
  the real child's persistent session and are **kept for real usage**, including
  after normal archival. There is no automatic session deletion hook.
- Failed full launches archive the imported child and remove their copy when
  cleanup succeeds. The live tests archived their agents before explicitly
  deleting all test-created full-memory copies and sidecar directories.
- The server part registers settings, the `/side`, `/tangent` and move-tab RPC
  handlers, two lifecycle listeners
  (`agent.turn.after`, `agent.archive.after`) that watch tangents, and the
  `agent.open.before` hook that gives tangents their tools. It uses
  short-lived installed SDK connections for native
  fork/import/config/label/timeline RPCs, authenticated to the published
  **loopback TCP** daemon under `PASEO_HOME` (or `~/.paseo`). Socket-only or
  unpublished endpoints are not supported and fail clearly. Local credentials
  are never sent to remote hosts. Tangent rows (append, the parent's timeline
  epoch, one live subscription per running tangent, closed when it ends) go
  through the plugin's own Paseo API, because the daemon accepts appends only
  from plugin sessions.
- **Reloading or enabling this plugin reopens every open agent's session** the
  next time it is prompted while idle (all agents, not just tangents): Paseo
  marks all sessions stale whenever a plugin with an `agent.open.before` hook
  starts. Seen live: unrelated OMP agents logged `refresh`/`resume` opens after a reload.
  An agent being created in the same instant as a reload failed once with
  "Session … not found" (OMP resumed a session file not yet written).
- Paseo SDK **0.18.0** (`@getpaseo/plugin`, `@getpaseo/client`) in this
  folder's own `node_modules` (`npm install`); requires Paseo ≥ 0.14.0.
  `npm run typecheck` and `npm test` run from this folder.

```sh
flock /tmp2/paseo-plugin.lock paseo plugin reload noice-side-agent
paseo plugin ls noice-side-agent
paseo plugin disable noice-side-agent
```

Disabling removes the commands and stops tangent watching, not existing agents
or saved sessions; pending tangents are picked up again when it is re-enabled.

