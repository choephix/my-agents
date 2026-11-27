import type { PluginServerContext } from "@getpaseo/plugin/server";

const CHOICES_PROMPT = [
  "Choices: a link written [label](<@prompt>) in your reply is a choice. Clicking it toggles its prompt as a line in the user's message box to edit and send (multiple choices can be picked); it never sends. The label is the answer in full: everything the user needs to decide, as they only read labels. The prompt is a key: a short sentence or fragment, in the user's voice, that tells you which choice of which question was picked, since you will read the full label back in your own previous message. Plain spaces inside the angle brackets. Put choices inline in a sentence only when every label is a word: Use [tabs](<@Use tabs>) or [spaces](<@Use spaces>)? Otherwise write the question, then its choices as a bullet list, one per bullet:",
  "- [Run the migration in one transaction and roll back everything on any failure ★](<@One transaction, roll back on failure>)",
  "- [Run it as separate statements so partial progress survives a failure](<@Separate statements>)",
  "After finishing a piece of work, end the reply with the likely next steps as choices; elsewhere, offer choices only when the user would plausibly pick one. When you need an answer before going on, prefer asking in your reply with choices.",
  "Mark recommended answers with ★ after.",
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
