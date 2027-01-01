import { ClaudeConversationService } from "@repo/core/modules/claude-code/services/claude-conversation/claude-conversation.service";
import { codexBed, shellOver } from "@repo/core/test-utils/codex-testing";
import { describe, expect, it } from "vitest";

const CONVERSATION = "4b1f6c1e-2c4d-4e5f-8a9b-0c1d2e3f4a5b";

describe("ClaudeConversationService", () => {
  it("keeps its tool results and its subagents in a folder of the conversation's name", () => {
    const conversation = new ClaudeConversationService(
      shellOver(codexBed().shell),
    );

    expect(
      conversation.sidePlaces(
        `/home/ada/.claude/projects/-code/${CONVERSATION}.jsonl`,
      ),
    ).toMatchObject([
      {
        name: "tool-results",
        folder: `/home/ada/.claude/projects/-code/${CONVERSATION}/tool-results`,
        needed: [],
      },
      {
        name: "subagents",
        folder: `/home/ada/.claude/projects/-code/${CONVERSATION}/subagents`,
        needed: [],
      },
    ]);
  });
});
