import { CodexStartDomainService } from "@repo/core/modules/session/domain/services/codex-start/codex-start.domain-service";
import {
  AGENT_INSTRUCTION,
  COMMANDING_AGENT_INSTRUCTION,
} from "@repo/core/modules/session/domain/session/agent-instruction.catalog";
import {
  SessionAggregate,
  type SessionChoices,
} from "@repo/core/modules/session/domain/session/session.aggregate";
import type { SessionPermissionMode } from "@repo/core/modules/session/domain/session/session.types";
import { describe, expect, it } from "vitest";

const AT = new Date("2026-12-20T10:00:00.000Z");
const SKILL_FILE = "/work/repo/.claude/skills/review/SKILL.md";
const FILES = {
  messageFile: "/data/codex-sessions/s1.message.json",
  schemaFile: "/data/codex-sessions/s1.schema.json",
  skillFile: SKILL_FILE,
  lockedFolder: null,
  requestsFolder: null,
};
const UNATTENDED =
  "Nobody is at the terminal of this run: no one answers a question or an approval. Do the whole step, then end with the final message the output schema asks for: reply holds your answer to the step, and outputs holds a value for each output of the step, or null for one you have no value for.";

function codexStep(
  choices: Partial<SessionChoices> = {},
  instruction: string | null = null,
): SessionAggregate {
  const session = SessionAggregate.create({
    id: "s1",
    taskId: "t1",
    conversationId: "c1",
    prompt: "Review",
    model: "gpt-6.2-sol",
    effort: "high",
    permissionMode: "ask",
    fastMode: false,
    at: AT,
    ...choices,
  });
  session.prepareStep(
    {
      seq: 1,
      title: null,
      prompt: "/review the login",
      model: choices.model ?? "gpt-6.2-sol",
      effort: choices.effort ?? "high",
      instruction,
      conversation: { kind: "new" },
      environment: {},
      agent: "codex",
    },
    AT,
  );
  return session;
}

const codex = new CodexStartDomainService();

const PROMPT = `Follow the skill /review: its instructions are in ${SKILL_FILE}. Read that file first, then do what it says with what follows.\n\n/review the login`;

describe("CodexStartDomainService", () => {
  it("runs codex exec once with the model, the effort, the instructions, the schema and the message file, the prompt last after --", () => {
    expect(codex.argumentsOf(codexStep(), FILES)).toEqual([
      "exec",
      "--skip-git-repo-check",
      "--sandbox",
      "workspace-write",
      "-m",
      "gpt-6.2-sol",
      "-c",
      'model_reasoning_effort="high"',
      "-c",
      `developer_instructions=${JSON.stringify(`${AGENT_INSTRUCTION}\n\n${UNATTENDED}\n\nVerdikt session: s1`)}`,
      "--output-schema",
      FILES.schemaFile,
      "-o",
      FILES.messageFile,
      "--",
      PROMPT,
    ]);
  });

  it.each<[SessionPermissionMode, string]>([
    ["own", "workspace-write"],
    ["ask", "workspace-write"],
    ["accept-edits", "workspace-write"],
    ["auto", "workspace-write"],
    ["full-access", "danger-full-access"],
  ])(
    "gives the permission mode %s the sandbox %s",
    (permissionMode, sandbox) => {
      const args = codex.argumentsOf(codexStep({ permissionMode }), FILES);

      expect(args.slice(2, 4)).toEqual(["--sandbox", sandbox]);
    },
  );

  it("keeps a session of a task whose folder is locked read-only, whatever its permission mode", () => {
    const args = codex.argumentsOf(
      codexStep({ permissionMode: "full-access" }),
      {
        ...FILES,
        lockedFolder: "/work/repo/.verdikt/tasks/t1",
      },
    );

    expect(args.slice(2, 4)).toEqual(["--sandbox", "read-only"]);
  });

  it("lets the agent write its requests in their folder, and says what the command does, once it has the command", () => {
    const args = codex.argumentsOf(codexStep(), {
      ...FILES,
      requestsFolder: "/data/command-mailbox/s1/requests",
    });

    expect(args.slice(2, 6)).toEqual([
      "--sandbox",
      "workspace-write",
      "--add-dir",
      "/data/command-mailbox/s1/requests",
    ]);
    const instruction = args.find((arg) =>
      arg.startsWith("developer_instructions="),
    );
    expect(instruction).toContain(
      JSON.stringify(COMMANDING_AGENT_INSTRUCTION).slice(1, -1),
    );
    expect(instruction).toContain(
      "Only a question the `verdikt` command puts to the user is answered",
    );
  });

  it("leaves the model to Codex when the step names none, and passes the effort it asks", () => {
    const args = codex.argumentsOf(
      codexStep({ model: "default", effort: "max" }),
      FILES,
    );

    expect(args).not.toContain("-m");
    expect(args.slice(4, 6)).toEqual(["-c", 'model_reasoning_effort="max"']);
  });

  it("adds the step's instruction after the agent instruction, before the unattended note", () => {
    const args = codex.argumentsOf(codexStep({}, 'Answer in "French".'), FILES);

    expect(args).toContain(
      `developer_instructions=${JSON.stringify(`${AGENT_INSTRUCTION}\n\nAnswer in "French".\n\n${UNATTENDED}\n\nVerdikt session: s1`)}`,
    );
  });

  it.each([
    {
      level: "a project skill",
      file: "/work/repo/.claude/skills/review/SKILL.md",
      call: "/review",
    },
    {
      level: "a personal skill",
      file: "/home/me/.claude/skills/notes/SKILL.md",
      call: "/notes",
    },
    {
      level: "an organisation skill",
      file: "/plugins/acme/skills/audit/SKILL.md",
      call: "/acme:audit",
    },
  ])(
    "names the file of $level and keeps the step's prompt as is",
    ({ file, call }) => {
      expect(codex.promptOf({ prompt: `${call} now`, skillFile: file })).toBe(
        `Follow the skill ${call}: its instructions are in ${file}. Read that file first, then do what it says with what follows.\n\n${call} now`,
      );
    },
  );

  it("keeps the data block of the step after its call", () => {
    const prompt = "/review the login\n\n<data>\nplan: ship it\n</data>";

    expect(codex.promptOf({ prompt, skillFile: SKILL_FILE })).toBe(
      `Follow the skill /review: its instructions are in ${SKILL_FILE}. Read that file first, then do what it says with what follows.\n\n${prompt}`,
    );
  });

  it("asks a reply and an empty set of outputs of a step that declares none", () => {
    expect(codex.schemaOf(null)).toEqual({
      type: "object",
      additionalProperties: false,
      required: ["reply", "outputs"],
      properties: {
        reply: { type: "string" },
        outputs: {
          type: "object",
          additionalProperties: false,
          required: [],
          properties: {},
        },
      },
    });
  });

  it("asks every declared output, each a string or null", () => {
    expect(codex.schemaOf(["verdict", "plan"])).toEqual({
      type: "object",
      additionalProperties: false,
      required: ["reply", "outputs"],
      properties: {
        reply: { type: "string" },
        outputs: {
          type: "object",
          additionalProperties: false,
          required: ["verdict", "plan"],
          properties: {
            verdict: { type: ["string", "null"] },
            plan: { type: ["string", "null"] },
          },
        },
      },
    });
  });

  it("reads the reply and the outputs of a valid closing message", () => {
    expect(
      codex.closingMessageOf(
        '{"reply":"Looks good.","outputs":{"verdict":"pass","plan":null}}',
      ),
    ).toEqual({
      message: {
        reply: "Looks good.",
        outputs: { verdict: "pass", plan: null },
      },
      problem: null,
    });
  });

  it.each([
    {
      given: "no file",
      text: null,
      problem: "Codex wrote no closing message",
    },
    {
      given: "text that is not JSON",
      text: "Looks good.",
      problem: "the closing message is not JSON",
    },
    {
      given: "a message without its reply",
      text: '{"outputs":{}}',
      problem: "the closing message does not follow its schema",
    },
    {
      given: "a message without its outputs",
      text: '{"reply":"Done."}',
      problem: "the closing message does not follow its schema",
    },
    {
      given: "an output that is not a string",
      text: '{"reply":"Done.","outputs":{"n":3}}',
      problem: "the closing message does not follow its schema",
    },
  ])("reads nothing from $given, and says why", ({ text, problem }) => {
    expect(codex.closingMessageOf(text)).toEqual({ message: null, problem });
  });
});
