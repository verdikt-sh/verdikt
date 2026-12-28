const ROLLOUT = "rollout-";
const CONVERSATION_EXTENSION = ".jsonl";

export function conversationFileNamed(
  name: string,
  conversationId: string,
): boolean {
  return (
    name.startsWith(ROLLOUT) &&
    name.endsWith(`-${conversationId}${CONVERSATION_EXTENSION}`)
  );
}
