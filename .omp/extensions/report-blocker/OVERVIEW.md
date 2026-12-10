# report-blocker

Gives agents a `report_blocker` tool: when a task or its environment is broken in a way the agent can't fix (dead credential or service, missing access, an impossible brief), it files one `get` memo in a slip box, so unattended runs (subagents, bots, schedules) surface the problem on the desk.

- Box: `~/.config/my-agents/report-blocker.json`, `{"boxes":{"default":"<box>","<profile>":"<box>"}}`. A key names an omp profile (`~/.omp/profiles/<profile>/`); `default` covers the rest. `REPORT_BLOCKER_BOX=<box>` overrides it. With no box configured, the tool tells the agent to put the problem in its final report.
- Memo: `memos/<date>-blocker-<slug>.md`, `kind: get`, one to-do ("fix it or settle"), reporter details in the "For agents" fold.
- The same title reported again on the same day, while its memo is open, adds a line to that memo instead of a new one.
- Loaded per profile through a symlink in that profile's `extensions/`. To disable: remove the symlink.
