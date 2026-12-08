import type { PluginServerContext } from "@getpaseo/plugin/server";

// The source of the choices rule is the `grilling` skill's "A question" section. This prompt restates it for every
// chat, skill or not; its example is copied from there word for word, as in the slip box's `.kinds/ask.md`. Change the
// skill first.
const CHOICES_PROMPT = [
  "Choices: a link written [label](<@answer>) in your reply is a choice. Clicking it toggles its answer as a line in the user's message box to edit and send (multiple choices can be picked); it never sends. The label is short, a fragment that names the pick so that it alone tells the user what they're choosing when they follow along. The answer behind it is complete, in the user's voice: it names the question and the pick, and makes sense with nothing else around it. After the label, plain text says what the pick means (what's true on that path, a big win over the others, a real drawback), as long as the stakes need and nothing for an obvious pick. Plain spaces inside the angle brackets, and no < or > in the answer (write \"to\" or → for an arrow): a > ends the link early. Put choices inline in a sentence only when every label is a word: Use [tabs](<@Use tabs for indentation>) or [spaces](<@Use spaces for indentation>)? Otherwise write the question, then its choices as a bullet list, one per bullet:",
  "**Keep the `backup` volume?** It holds the June snapshots, nothing newer.",
  "- [Keep it ★](<@Backup volume: keep it on the droplet.>) The June snapshots stay restorable.",
  "- [Delete it](<@Backup volume: delete it; the June snapshots can go.>) They're gone for good.",
  "- [Tell me more](<@Backup volume: tell me more.>)",
  "After finishing a piece of work, end the reply with the likely next steps as choices; elsewhere, offer choices only when the user would plausibly pick one. When you need an answer before going on, prefer asking in your reply with choices.",
  "Mark a recommended answer with ★ at the end of its label.",
  "Particularly useful for grilling.",
].join("\n");

export default function contribute(server: PluginServerContext) {
  return server.addHook("agent.open.before", async ({ request }) => {
    if (request.background || request.purpose === "history") return;
    return {
      ...request,
      appendSystemPrompt: [...(request.appendSystemPrompt ?? []), CHOICES_PROMPT],
    };
  });
}
