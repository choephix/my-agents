import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";

/**
 * `report_blocker`: an agent that finds its task or environment broken files
 * one slip-box memo (kind `get`) per problem, so the user finds it on the desk
 * after an unattended run.
 *
 * The box comes from `~/.config/my-agents/report-blocker.json`:
 * `{"boxes":{"default":"/home/user/notes/slipbox","work":"/home/user/work/.slipbox"}}`.
 * A key names an omp profile (`~/.omp/profiles/<key>/`); `default` covers the
 * default profile and any profile without its own key. `REPORT_BLOCKER_BOX`
 * overrides both (used for testing).
 *
 * The same title reported again on the same day, while that memo is still
 * open, adds a line to it instead of a new memo, so a fleet of subagents
 * hitting one dead service makes one memo.
 */

const HOME = homedir();
const CONFIG = path.join(HOME, ".config/my-agents/report-blocker.json");

function boxFor(sessionFile: string | undefined): string | undefined {
	if (process.env.REPORT_BLOCKER_BOX) return process.env.REPORT_BLOCKER_BOX;
	if (!existsSync(CONFIG)) return undefined;
	const boxes: Record<string, string> = JSON.parse(readFileSync(CONFIG, "utf8")).boxes ?? {};
	const profile = sessionFile?.match(/\/\.omp\/profiles\/([^/]+)\//)?.[1];
	return (profile && boxes[profile]) || boxes.default;
}

function sofiaNow(): { date: string; time: string } {
	const parts = Object.fromEntries(
		new Intl.DateTimeFormat("en-GB", {
			timeZone: "Europe/Sofia",
			year: "numeric",
			month: "2-digit",
			day: "2-digit",
			hour: "2-digit",
			minute: "2-digit",
			hourCycle: "h23",
		})
			.formatToParts(new Date())
			.map(p => [p.type, p.value]),
	);
	return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

function slugify(title: string): string {
	return (
		title
			.toLowerCase()
			.normalize("NFKD")
			.replace(/[^a-z0-9]+/g, "-")
			.replace(/^-+|-+$/g, "")
			.split("-")
			.slice(0, 6)
			.join("-") || "blocker"
	);
}

/** The project the memo is about: the git root above `cwd`, else `cwd`, with `~` for home. */
function projectOf(cwd: string): string {
	let dir = cwd;
	while (dir !== path.dirname(dir)) {
		if (existsSync(path.join(dir, ".git"))) break;
		dir = path.dirname(dir);
	}
	const root = dir === path.dirname(dir) ? cwd : dir;
	return root.startsWith(HOME) ? `~${root.slice(HOME.length)}` : root;
}

/** One line: newlines would break front matter and table-free prose alike. */
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

export default function reportBlocker(pi: ExtensionAPI): void {
	const z = pi.zod;
	pi.registerTool({
		name: "report_blocker",
		label: "Report blocker",
		description:
			"Tell Stefan that your task or its environment is broken in a way you can't fix: a dead credential or service, missing access, a contradictory or impossible brief. " +
			"Files one memo on his desk; nobody answers during this run, so keep working on whatever it doesn't block. " +
			"For when he isn't in the conversation (subagents, scheduled or bot runs); in a chat with him, tell him in your reply. " +
			"Write for someone reading it a day later with no context. Never include secret values or file contents.",
		parameters: z.object({
			title: z.string().describe("Short plain title naming what is broken, e.g. 'PostHog key rejected by the query API'"),
			what: z.string().describe("What is broken and how you know, in one to three sentences"),
			blocks: z.string().describe("What it stops: the task or step you couldn't finish"),
			tried: z.string().describe("What you tried before reporting"),
		}),
		loadMode: "essential",
		approval: "read",
		async execute(_id, params, _signal, _onUpdate, ctx) {
			const sessionId = ctx.sessionManager.getSessionId() ?? "unknown";
			const sessionFile = ctx.sessionManager.getSessionFile();
			const box = boxFor(sessionFile);
			if (!box) {
				return { content: [{ type: "text", text: `Not filed: no box configured in ${CONFIG}. Say it in your final report instead.` }] };
			}
			const memos = path.join(box, "memos");
			mkdirSync(memos, { recursive: true });

			const { date, time } = sofiaNow();
			const title = oneLine(params.title);
			const model = ctx.models.current();
			const modelName = model ? `${model.provider}/${model.id}` : "unknown model";
			const agent = ctx.agent;
			const who = agent.kind === "sub" ? `subagent \`${agent.name}\`` : "main agent";
			const reporter = `${who} (${modelName}) in session \`${sessionId}\` at ${time}, cwd \`${ctx.cwd}\``;

			// Same problem already filed today and still open: add to it.
			const base = `${date}-blocker-${slugify(title)}`;
			let file = path.join(memos, `${base}.md`);
			for (let n = 2; existsSync(file); n++) {
				const existing = readFileSync(file, "utf8");
				if (!/^settled:/m.test(existing) && existing.includes("</details>")) {
					const i = existing.lastIndexOf("</details>");
					const line = `- Also reported by ${reporter}: ${oneLine(params.what)}\n\n`;
					writeFileSync(file, existing.slice(0, i) + line + existing.slice(i));
					return {
						content: [{ type: "text", text: `Added to the open memo ${file}. Nobody answers during this run.` }],
					};
				}
				file = path.join(memos, `${base}-${n}.md`);
			}

			const memo = [
				"---",
				"kind: get",
				"emoji: 🚧",
				`about: ${projectOf(ctx.cwd)}`,
				`from: session:${sessionId}`,
				`owner: session:${sessionId}`,
				"---",
				"",
				`# ${title}`,
				"",
				`An agent hit something it couldn't fix and reported it here: ${oneLine(params.what)}`,
				"",
				`It stopped this: ${oneLine(params.blocks)}`,
				"",
				"- [ ] Fix it, or settle this memo if it isn't a problem.",
				"",
				"Nobody waits on an answer; the run went on with whatever this didn't block. Once it's fixed, rerun the blocked work or settle this memo.",
				"",
				"<details>",
				"<summary>For agents</summary>",
				"",
				`Reported through \`report_blocker\` by ${reporter}.${sessionFile ? ` Session file: \`${sessionFile}\`.` : ""} What it tried: ${oneLine(params.tried)}`,
				"",
				"</details>",
				"",
			].join("\n");
			writeFileSync(file, memo, { flag: "wx" });
			return { content: [{ type: "text", text: `Filed ${file}. Nobody answers during this run.` }] };
		},
	});
}
