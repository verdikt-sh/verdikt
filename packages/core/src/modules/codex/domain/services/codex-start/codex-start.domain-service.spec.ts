import type {
  AgentPermissionMode,
  AgentUnattendedRun,
} from "@repo/core/modules/agent-provider/domain/agent/agent.types";
import { CodexStartDomainService } from "@repo/core/modules/codex/domain/services/codex-start/codex-start.domain-service";
import {
  type StartingChoices,
  startingSession,
  unattendedRunOf,
  STARTING_SESSION,
  VERDIKT_COMMANDING_INSTRUCTION,
  VERDIKT_INSTRUCTION as AGENT_INSTRUCTION,
} from "@repo/core/test-utils/agent-start-testing";
import { describe, expect, it } from "vitest";

const AT = new Date("2026-12-20T10:00:00.000Z");
const SKILL_FILE = "/work/repo/.claude/skills/review/SKILL.md";
const EARLIER = "0190a3c2-7b1e-7c00-9000-00000000000e";
const FILES = {
  messageFile: "/data/codex-sessions/s1.message.json",
  schemaFile: "/data/codex-sessions/s1.schema.json",
  speed: null,
  settings: ["-c", "one=1"],
};
const UNATTENDED =
  "Nobody is at the terminal of this run: no one answers a question or an approval. Do the whole step, then end with the final message the output schema asks for. reply holds your answer to the step: when the step asks for a last line once it is done, that line ends reply. outputs holds a text for each output of the step, or null for one you have no value for. This message alone records the outputs of this run: where the step says to record them with a command, leave that command out, and the step is done without it.";

interface CodexStepOptions {
  instruction?: string | null;
  lockedFolder?: string | null;
  requestsFolder?: string | null;
}

function codexStep(
  choices: Partial<StartingChoices> = {},
  {
    instruction = null,
    lockedFolder = null,
    requestsFolder = null,
  }: CodexStepOptions = {},
): AgentUnattendedRun {
  const session = startingSession(AT, {
    model: "gpt-6.2-sol",
    permissionMode: "ask",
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
  return unattendedRunOf(session, {
    accountEnv: {},
    lockedFolder,
    requestsFolder,
    hooks: null,
    mcpConfig: null,
    conversationNamedBy: "agent",
    skillFile: SKILL_FILE,
    outputs: [],
  });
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
      `developer_instructions=${JSON.stringify(`${AGENT_INSTRUCTION}\n\n${UNATTENDED}\n\nVerdikt session: ${STARTING_SESSION}`)}`,
      "-c",
      "one=1",
      "--output-schema",
      FILES.schemaFile,
      "-o",
      FILES.messageFile,
      "--",
      PROMPT,
    ]);
  });

  it("gives the speed of the user's settings, and writes it beside the mark of the session", () => {
    const args = codex.argumentsOf(codexStep(), {
      ...FILES,
      speed: { tier: "priority", from: AT },
    });

    expect(args).toContain('service_tier="priority"');
    expect(args.join(" ")).toContain(
      String.raw`Verdikt speed: priority from ${AT.toISOString()}\n\nVerdikt session: ${STARTING_SESSION}`,
    );
  });

  it.each<[AgentPermissionMode, string]>([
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
      codexStep(
        { permissionMode: "full-access" },
        { lockedFolder: "/work/repo/.verdikt/tasks/t1" },
      ),
      FILES,
    );

    expect(args.slice(2, 4)).toEqual(["--sandbox", "read-only"]);
  });

  it("lets the agent write its requests in their folder, and says what the command does, once it has the command", () => {
    const args = codex.argumentsOf(
      codexStep({}, { requestsFolder: "/data/command-mailbox/s1/requests" }),
      FILES,
    );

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
      JSON.stringify(VERDIKT_COMMANDING_INSTRUCTION).slice(1, -1),
    );
    expect(instruction).toContain(
      "Only a question the `verdikt` command puts to the user is answered",
    );
  });

  describe.each([
    {
      goes: "resumes",
      conversation: { kind: "resume", id: EARLIER },
      command: ["resume", "--", EARLIER],
    },
    {
      goes: "forks",
      conversation: { kind: "fork", from: EARLIER, id: "minted" },
      command: ["fork", "--", EARLIER],
    },
  ] as const)(
    "a step that $goes a conversation",
    ({ conversation, command }) => {
      it.each([
        { mode: "ask", lockedFolder: "/t1", sandbox: "read-only" },
        { mode: "ask", lockedFolder: null, sandbox: "workspace-write" },
        {
          mode: "full-access",
          lockedFolder: null,
          sandbox: "danger-full-access",
        },
      ] as const)(
        "passes the sandbox $sandbox again, which Codex would otherwise forget",
        ({ mode, lockedFolder, sandbox }) => {
          const args = codex.argumentsOf(
            {
              ...codexStep({ permissionMode: mode }, { lockedFolder }),
              conversation,
            },
            FILES,
          );

          expect(args.slice(0, 4)).toEqual([
            "exec",
            "--skip-git-repo-check",
            "--sandbox",
            sandbox,
          ]);
          expect(args.indexOf("--sandbox")).toBeLessThan(
            args.indexOf(command[0]),
          );
        },
      );

      it("writes the instruction in the prompt, since Codex reads the option in a new conversation only", () => {
        const args = codex.argumentsOf({ ...codexStep(), conversation }, FILES);

        expect(args.slice(-4, -1)).toEqual(command);
        expect(args.at(-1)).toBe(
          `${AGENT_INSTRUCTION}\n\n${UNATTENDED}\n\nVerdikt session: ${STARTING_SESSION}\n\n${PROMPT}`,
        );
        expect(args.join(" ")).not.toContain("developer_instructions");
      });
    },
  );

  it("does not send a step it continues back to its skill", () => {
    const args = codex.argumentsOf(
      { ...codexStep(), prompt: "Go on.", skillFile: null },
      FILES,
    );

    expect(args.at(-1)).toBe("Go on.");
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
    const args = codex.argumentsOf(
      codexStep({}, { instruction: 'Answer in "French".' }),
      FILES,
    );

    expect(args).toContain(
      `developer_instructions=${JSON.stringify(`${AGENT_INSTRUCTION}\n\nAnswer in "French".\n\n${UNATTENDED}\n\nVerdikt session: ${STARTING_SESSION}`)}`,
    );
  });

  it("asks a reply and an empty set of outputs of a step that declares none", () => {
    expect(codex.schemaOf([])).toEqual({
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
