import { ConversationFileDomainService } from "@repo/core/modules/session/domain/services/conversation-file/conversation-file.domain-service";
import { CLAUDE_CONVERSATION } from "@repo/core/test-utils/agent-testing";
import { describe, expect, it } from "vitest";

const CONVERSATION = "4b1f6c1e-2c4d-4e5f-8a9b-0c1d2e3f4a5b";
const AMONG = {
  isNamed: (inside: readonly string[]) =>
    CLAUDE_CONVERSATION.isNamed(inside, CONVERSATION),
  folders: [
    "/var/home/.claude/projects",
    "/private/var/home/.claude/projects/",
  ],
};

describe("ConversationFileDomainService", () => {
  const files = new ConversationFileDomainService();

  it.each([
    {
      case: "the file Claude Code names after the conversation, under projects",
      file: `/var/home/.claude/projects/-work-repo/${CONVERSATION}.jsonl`,
      accepted: true,
    },
    {
      case: "the same file under the real path of the config folder",
      file: `/private/var/home/.claude/projects/-work-repo/${CONVERSATION}.jsonl`,
      accepted: true,
    },
    {
      case: "a relative path",
      file: `.claude/projects/-work-repo/${CONVERSATION}.jsonl`,
      accepted: false,
    },
    {
      case: "a path that climbs out",
      file: `/var/home/.claude/projects/../projects/-work-repo/${CONVERSATION}.jsonl`,
      accepted: false,
    },
    {
      case: "the projects folder's parent, as a project folder",
      file: `/var/home/.claude/projects/../${CONVERSATION}.jsonl`,
      accepted: false,
    },
    {
      case: "the projects folder itself, as a project folder",
      file: `/var/home/.claude/projects/./${CONVERSATION}.jsonl`,
      accepted: false,
    },
    {
      case: "a path with an empty part",
      file: `/var/home/.claude/projects//${CONVERSATION}.jsonl`,
      accepted: false,
    },
    {
      case: "a file named after another conversation",
      file: "/var/home/.claude/projects/-work-repo/9d2c1b0a-1111-4222-8333-444455556666.jsonl",
      accepted: false,
    },
    {
      case: "a file outside projects",
      file: `/var/home/.claude/${CONVERSATION}.jsonl`,
      accepted: false,
    },
    {
      case: "a file deeper than a project folder",
      file: `/var/home/.claude/projects/-work/repo/${CONVERSATION}.jsonl`,
      accepted: false,
    },
    {
      case: "a file in a folder that only starts like projects",
      file: `/var/home/.claude/projects-old/-work/${CONVERSATION}.jsonl`,
      accepted: false,
    },
  ])("accepts $case: $accepted", ({ file, accepted }) => {
    expect(files.accepts(file, AMONG)).toBe(accepted);
  });

  it("accepts nothing when no projects folder is known", () => {
    const file = `/var/home/.claude/projects/-work-repo/${CONVERSATION}.jsonl`;

    expect(files.accepts(file, { ...AMONG, folders: [] })).toBe(false);
  });
});
