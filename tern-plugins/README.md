# Tern plugins

Plugins for [Tern](https://stencil.so/tern). Install them on every machine whose Tern app you use: a plugin's window half runs in that app, not on the server its tabs live on. Run these in a terminal on that machine (`git` must be installed).

## [Choices](choices)

Click an agent's `[label](<@prompt>)` link in an omp chat to put `> prompt` into omp's message box, ready to edit and send.

```sh
tern plugin install github.com/choephix/my-agents/tern-plugins/choices --force
```

`--force` replaces an installed copy, so the same command installs and updates.

## [Markdown embeds](md-embed)

Draws the embeds of the [md-embed omp extension](../.omp/extensions/md-embed) (`![[/abs/file.md]]` in a reply) as quiet dashed cards instead of blue NOTE callouts. A settled slip's card is gray, tagged `settled` and folded to its file line until clicked.

```sh
tern plugin install github.com/choephix/my-agents/tern-plugins/md-embed --force
```

## [Slip reader](slip-reader)

Opening a memo or capture of a slip box anywhere in Tern (a path in a chat, the Files pane, a desk link) shows a glass quick look: the slip in Tern's own Markdown, with what it links as buttons at the foot. Enter (or Open reader) opens the slip-box desk's own reader for it in a browser block beside, where every embed, footnote and answer works; Float puts it in a picture in picture, In place in the focused pane's slot, Source opens the file. Ctrl-clicking a desk link skips the quick look. The quick look shows no pictures (Tern draws none in a window mount) and its text links don't open: use the buttons. Needs the desk running: after installing, run Palette › "Slip reader: set desk address" once on that machine and paste the desk's address.

```sh
tern plugin install github.com/choephix/my-agents/tern-plugins/slip-reader --force
```

## [Theme rules](theme-rules)

Switches Tern's theme by rules: the focused omp's profile, the current session, the session's host. The rules are a JSON file on the server your agents run on, served over HTTP (webshare: `~/www/webshare/tern-theme` → `~/.config/tern-theme`), so an agent there edits the file and the theme follows on the next focus change. After installing, run Palette › "Theme rules: set rules URL" once on that machine and paste the file's URL (`<webshare origin>/tern-theme/rules.json`). Palette › "Theme rules: why this theme" shows the host, session and profile Tern sees and which rule matched.

```sh
tern plugin install github.com/choephix/my-agents/tern-plugins/theme-rules --force
```

## [Titles](titles)

Ctrl+Shift+T (or Palette › "Retitle this tab") names the focused tab after its subject, in a word or two, set apart from the session's other tabs, the way the [noice-titles Paseo plugin](../paseo-plugins/noice-titles) names agent tabs. The model sees an omp tab's recent chat, or a shell tab's last lines. Each press gives a new title, different from the last five. A `↻` before the tab's title shows the model is working (2–5 s); a toast reports the result. A name typed while it works wins.

The model runs on the machine the tab's programs run on, through its `omp` (`anthropic/claude-haiku-5-5`, `@tiny` if that fails), so install it there as well as on the machine whose Tern app you use. On a PC, Ctrl+Shift+T is Tern's New tab: on its first start the plugin binds the chord to itself in that machine's `settings.json` keybinds, once; New tab stays in the palette and the tab bar's +.

```sh
tern plugin install github.com/choephix/my-agents/tern-plugins/titles --force
```
