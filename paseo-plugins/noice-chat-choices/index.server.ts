import type { PluginServerContext } from "@getpaseo/plugin/server";

const CHOICES_PROMPT = [
  "Choices: a link written [label](<@answer>) in your reply is a choice. Clicking it toggles its answer as a line in the user's message box to edit and send (multiple choices can be picked); it never sends. The label is short, a fragment that names the pick so that it alone tells the user what they're choosing when they follow along. The answer behind it is complete, in the user's voice: it names the question and the pick, and makes sense with nothing else around it. After the label, plain text says what the pick means (what's true on that path, a big win over the others, a real drawback), as long as the stakes need and nothing for an obvious pick. Plain spaces inside the angle brackets, and no < or > in the answer (write \"to\" or → for an arrow): a > ends the link early. Put choices inline in a sentence only when every label is a word: Use [tabs](<@Use tabs for indentation>) or [spaces](<@Use spaces for indentation>)? Otherwise write the question, then its choices as a bullet list, one per bullet:",
  "- [One transaction (recommended)](<@Migration: run it in one transaction and roll back everything on any failure.>) Nothing half-applied; a failure late in the run redoes it all.",
  "- [Separate statements](<@Migration: run it as separate statements, so partial progress survives a failure.>) Progress survives a failure; a half-migrated database is possible.",
  "After finishing a piece of work, end the reply with the likely next steps as choices; elsewhere, offer choices only when the user would plausibly pick one. When you need an answer before going on, prefer asking in your reply with choices.",
  "Mark a recommended answer with (recommended) at the end of its label.",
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
