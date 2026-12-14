# Usage rings

The sidebar footer shows one small ring for each AI account. The provider's logo sits inside the ring, and each usage limit (5-hour, weekly, monthly…) fills its own arc. Hover a ring to see the details. Click it to open Paseo's own Usage window.

Installed from `~/workspace/my-agents/paseo-plugins/noice-usage-rings`. Refresh the Paseo web or desktop app after a plugin reload.

## Set up

1. **Settings → Sidebar → Footer:** turn off Paseo's own **Usage** row. Its icon then moves into the footer's icon row, and the rings take the row's place.
2. **Settings → Plugins → Usage rings:** pick accounts, limits and logo colors. The Command Center also has **Usage rings settings** while a workspace is open.

## The ring

- Each account's limits split the circle into equal arcs, with a small gap between arcs and a gap at the bottom.
- **One limit** makes a gauge open at the bottom, filling clockwise.
- **Two limits** are the left and right sides, both filling bottom-up. Claude shows 7d on the left and 5h or Fable on the right.
- **Three limits** are left, top and right. The top arc fills from left to right.
- **Four limits** make four diagonal arcs, two per side, all filling bottom-up. Antigravity puts its Gemini limits on the left and its Claude & GPT limits on the right, with 5h at the bottom of each side.
- **More limits** follow the same rule: the first half climbs the left side and the second half climbs the right side, mirrored. An odd one out goes on top.
- **Order of limits:** the plain weekly limit (one with no model family or tier) comes first, so it always sits on the left. The rest are grouped by model family or tier as the source lists them, with the shorter window first in each group.
- **Arc color** follows **Color by** in Settings:
  - **Limit type** (default): each kind of limit keeps one color, however full it is. Defaults:

    | Kind | Matches | Color |
    |---|---|---|
    | 5-hour / session | `5h` windows | `#5BC4D6` |
    | Weekly | `7d`, `1w`, `weekly` | `#6D9CF2` |
    | Fable | Claude's Fable tier, ahead of its weekly window | `#B98AE8` |
    | Monthly | `monthly`, `mo` | `#63C293` |
    | Daily | `1d`, `daily` | `#D9A760` |
    | Other | any other window | `#8C96A6` |

    A spent arc turns dried-blood `#7F1D1D`. **Spent override** decides when: at 100% (default; the share the hover card rounds to 100%), from the danger threshold, or never.
  - **Usage level**: green, then amber from 60%, then red from 85%. Both thresholds are settings.
- **A limit with no number** from its source shows only its empty track, never 0%.
- **Stale rings** draw at 45% opacity. This happens when a source's latest read failed and its numbers are from an earlier read.

## Bars instead of rings

**Show as → Bars** in Settings draws each account as its logo with one thin bar per limit stacked below it. Bars are 70% of the size setting wide (15 / 18 / 21 px); the logo is 85% of the bar width, centered above them. Bars follow the ring's order from top to bottom, fill left to right, and take the same colors as the arcs. The empty part of a bar is the theme's text color at 22% opacity, so a limit with no number shows that empty track. Hovering an account raises its bars: the empty part goes to 38%, and the filled part takes a quarter of the text color on top. Accounts line up along the top of their logos, so stacks of different heights stay in line. Stale accounts draw at 45% opacity. Hover and click work as with rings.

## Hover card and click

- **Hover:** provider, plan, email, then one bar per shown limit with its % and its reset time. Bars take their arc's color. A limit with no reset time yet reads "not started". The last line says how old the numbers are, or that they are stale and why.
- **Click:** presses Paseo's own Usage entry (the footer icon, else the Usage row), which opens the Usage window. Plugins have no API for that window, so this works only where that entry is in the page: web and desktop, including phone-width web, where the entry is in the **More** sheet.
- **When no entry is found** (native apps, or Usage hidden in the footer's overflow menu): the click opens a popover with every shown account's details instead, plus **Refresh** and **Settings** buttons.

## Settings

Stored per host, so the web, desktop and phone apps share them.

- **Accounts:** every account the sources report, in the footer's order. Each row has:
  - a live preview in the chosen look;
  - an on/off switch for the account;
  - ↑ ↓ buttons to reorder;
  - **logo color**: the default text color, one of 9 swatches, or any `#RRGGBB`, so accounts of one provider are told apart by color;
  - one chip per limit, which turns that limit's arc on or off.
- **Display:**
  - **Show as**: Rings or Bars;
  - **Size**: Small, Medium or Large (rings 22 / 26 / 30 px, bars 70% of that);
  - **Color by**: Limit type or Usage level;
  - with Usage level: the amber and red thresholds;
  - with Limit type: **Spent override** (At 100% (spent), At danger threshold, Off), **Danger from** when the override uses the threshold, and one color row per kind plus the spent color (hidden while the override is off). Each row has swatches, any `#RRGGBB`, and a reset to the default;
  - **Show new accounts**: whether accounts that appear later get a ring by themselves.
- **Sources:** turn each source on or off. Each shows how many accounts it found, when it was last checked, and its error, if any. There is also how often to ask the sources (1–30 min, default 5) and **Refresh now**.

## Where the numbers come from

The daemon runs two commands and parses their JSON. No credentials are read or stored.

- **`omp usage --json`** gives one report per account, for every provider OMP is signed in to: Claude, Codex, Cursor, Grok and Google AI Ultra on this machine. Plan names come from the report: "Max 5x", "Pro". OMP caches the provider calls itself; a warm call takes about 0.2 s.
- **`agy usage --json`** is the Antigravity CLI. It gives the Gemini and the Claude & GPT model groups, each with a 5-hour and a weekly limit, and takes about 2 s. Its output names no account. The email comes from the `active` field of `~/.gemini/google_accounts.json`; the token files beside it are never touched. Only the one signed-in Antigravity account is shown.

Both commands must be on the daemon's `PATH`. The Paseo unit's `PATH` includes `~/.local/bin`, where both live.

## Refresh and cost

- **Server:** the daemon keeps each source's last answer and asks again only once that answer is older than the refresh setting.
  - With no answer yet, a request waits for one.
  - With an old one, the request returns it at once and refreshes in the background.
  - A failed read keeps the previous accounts, marked stale, together with the error.
- **Client:** each app asks the daemon once a minute while the app is visible. Rings re-render only when the numbers change.
- **Measured idle cost** (2026-12-14, lab daemon, Chrome on the NVIDIA RTX 3060 GPU, 70 s windows that each include one poll):

  | Rings | Layouts | Style recalcs | Script |
  |---|---|---|---|
  | shown | 0 | 0 | 0.11 ms/s |
  | item turned off | 0 | 0 | 0.07 ms/s |

## Files

- `server/omp.ts`, `server/agy.ts`: turn each command's JSON into accounts and limits. `server/util.ts` sorts each limit into a kind.
- `server/service.ts`: per-source cache, refresh and stale handling.
- `shared/model.ts`: snapshot shape and the `usage-rings.snapshot` RPC. `shared/settings.ts`: the settings document.
- `client/ring.ts`: builds the ring as one SVG string, drawn with the SDK's `Icon`, because plugins can't import `react-native-svg`. Its `limitColor` colors both arcs and hover-card bars.
- `client/marks.ts`: provider logos copied from Paseo's own usage-source icons, plus a Gemini-style sparkle for Google.
- `client/glyph.tsx`: draws one account as a ring or as logo plus bars.
- `client/footer.tsx`: footer row, hover card, click handling and fallback popover. `client/settings-screen.tsx`: the settings page.

## Not verified

- **Native iOS and Android apps:** not run. The rings, the fallback popover and the settings page use only cross-platform components, but they are untested there.
- **Hover:** needs a mouse. Phones get details only through the click, from Paseo's Usage window or the popover.
