---
name: share-on-my-droplet
description: Use when the user explicitly asks to publish HTML pages, images, videos, or asset folders publicly on their droplet or public symlink sites (configured in ~/.config/my-agents/local.md).
---

Read `~/.config/my-agents/local.md` for the configured public sites, then publish with `~/.agents/skills/share-on-my-droplet/share`:

```sh
share <local-file-or-folder> <remote-path>        # copy to the droplet public asset site, verify, print link(s)
share ls [remote-path]                            # list published files
share rm <remote-path>                            # unpublish

share link <local-file-or-folder> <site>/<path>   # serve live from local ~/www/<site>/ by symlink, no copy
share ls <site>[/path]                            # list what is linked
share unlink <site>/<path>                        # unpublish (source untouched)
```

Give the user the printed link. Uploads over 100 MB fail; confirm with the user, then rerun with `--force`. For big content, use `link` instead.

Link output folders, not repos: everything inside a linked folder is public at a guessable path (dot paths are never served).

Paths (all sites):
- Work demos/plans/artifacts: `nilo/<effort>/<type>/`, where type is `demo/` (HTML demos), `plans/` (`.md` plans and similar), or `artifacts/` (screenshots, text files). PR reviews: `nilo/pr-review-<num>/`.
- AI benches and generative-AI capability experiments: `benches/<effort-or-project>/v<n>/`.
