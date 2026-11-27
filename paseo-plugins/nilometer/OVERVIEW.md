# Nilometer

Nilometer is the inbox and doing board inside Paseo. It displays the cards Axalon Mainframe exposes through `/desk.json`, with Inbox and Doing tabs, and writes memo actions through Mainframe's `/api/inbox`.

Open it from the "Nilometer" row at the top of the sidebar or from the command center. The row shows how many unsettled, blocking Inbox cards are waiting.

## What it shows

The screen uses Paseo's own style: its tab strip, project badges and status colours, with compact type so more cards fit.

- Inbox and Doing tabs show live counts. Inbox has a filter button that steps through blocking, revisit and whenever priorities.
- Cards are grouped by their asker or owner. Tap a heading to fold a group into a pill above the board. Settled cards are kept in a folded group at the end.
- Each card shows its title, a short body lead, blocks in a small red callout, hashtags, the first link, pull requests not already in the text, and its asker or owner.
- Doing cards include links to their memos. Links open externally, while a linked Paseo agent opens in its tab.
- Pull request numbers are coloured by their GitHub state: purple for merged, green for ready to merge, amber for open but not ready, red for conflicts, gray for drafts, and struck through when closed.
- Tap a card to open a Paseo dialog with the full body, every pull request, people, links, hashtags and the source URL. Open unsettled memos also expose Star, Settle and Open tab. Memos are answered on Mainframe's desk, by pressing one of their choices.
- Tap the asker or owner to open that agent. On an Inbox card this also inserts a `Re:` pointer to the card URL straight into that chat's composer (without duplicating it if already present) and focuses it, falling back to copying if the composer is unavailable. The dialog has an explicit **Open tab** button; when a tab is gone, tapping copies the command that revives it.

When the screen is narrower than three columns (956 px of its own width, so a docked sidebar counts) or on a phone, the groups become full-width sections in one list; folding still moves a group to the pills above. Pull down to read the desk again.

## Writes

Writes need no token: Mainframe's `/api/inbox` is open on the local network. The plugin calls:

- `POST /api/inbox/<name>/star` with `{}` to toggle the star;
- `POST /api/inbox/<name>/settle` with `{outcome?}`.

## Notifications

The server watches Mainframe's open inbox directory (`$MAINFRAME_DESK_DIR/inbox/open` when set, otherwise derived from the open card paths returned by `/desk.json`) with `fs.watch` — avoiding Mainframe's `/events` SSE stream, whose subscriber count keeps Mainframe's own background pollers awake. On startup, it seeds its known set of unsettled blocking Inbox cards from `/desk.json` without notifying (and if Mainframe is down at startup, the first successful read seeds and starts watching without notifying). When a `.md` change lands in `inbox/open`, it debounces (500 ms), reads `/desk.json`, and calls `server.notifications.send` once for each newly arrived unsettled blocking Inbox card:

- `title`: `Nilometer · <title>` (plain text, <= 160 chars).
- `body`: concise summary of `blocks`, body lead and asker (<= 500 chars).
- `key`: `nilometer-card:<name>` (dedup key).
- `open`: `{ type: "screen", screenId: "desk", params: { card: <name> } }` and `data: { cardId: <name> }`.

Tapping a notification runs `client.onNotificationOpen`, opening the Nilometer screen with `card` and refreshing the desk to open that card's dialog directly.

## Where the data comes from

The plugin reads `http://127.0.0.1:7070/desk.json` from Axalon Mainframe on the daemon's machine. Mainframe owns the desk parser and GitHub snapshot; Nilometer only validates and renders the response. The UI reads the desk when the screen opens and when the app comes back into focus; the server reads it on startup and when `inbox/open` changes on disk. Neither polls.

If Mainframe isn't running, the screen says so and offers to try again.
