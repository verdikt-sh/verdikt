import { fakeFlowDiskOf } from "@repo/core/test-utils/flow-testing";
import {
  bootCommands,
  COMMAND_ROOT,
  type CommandBed,
} from "@repo/host/test/command-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-00000000e001";
const SESSION = "0190a3c2-7b1e-7c00-9000-00000000e001";
const BASE_COMMIT = "a".repeat(40);
const BRANCH_COMMIT = "b".repeat(40);
const LAUNCH = "#!/bin/sh\necho base\n";
const ON_BRANCH = "#!/bin/sh\necho branch\n";
const LAUNCH_PATH = ".verdikt/launch.sh";
const LAST_PATH = ".verdikt/flows/last.yaml";
const LAST = [
  "version: 2",
  "steps:",
  "  - id: scope",
  "    ask: Ship it?",
  "    next: { yes: end, no: end }",
  "",
].join("\n");
const AUDIT = [
  "version: 2",
  "inputs:",
  "  note: { type: text }",
  "labels:",
  "  client: house",
  "steps:",
  "  - id: scope",
  "    ask: Ship it?",
  "    next: { yes: end, no: end }",
  "",
].join("\n");
const VAULT = AUDIT.replace(
  "  note: { type: text }",
  "  token: { type: text, secret: true }\n  note: { type: text }",
);
const TRUST = "verdikt flow trust --repo platform";

describe("what a start asks about the setup script of a repo", () => {
  let bed: CommandBed;

  beforeEach(async () => {
    bed = await bootCommands();
    bed.fakes.git.addRepository({
      root: COMMAND_ROOT,
      userName: "Ada",
      remotes: { origin: ["main", "release"] },
    });
    bed.fakes.git.commitBase({
      root: COMMAND_ROOT,
      commit: BASE_COMMIT,
      tree: { [LAUNCH_PATH]: LAUNCH, [LAST_PATH]: LAST },
    });
    fakeFlowDiskOf(bed.app).put(`${COMMAND_ROOT}/.verdikt/flows`, [
      { name: "last", text: LAST },
    ]);
  });

  afterEach(async () => {
    const { errors } = bed;
    await bed.close();
    if (errors.length > 0) {
      throw new AggregateError(errors);
    }
  });

  async function taskCount(): Promise<number> {
    const { out } = await bed.run(["task", "list", "--json"]);
    const { tasks }: { tasks: unknown[] } = JSON.parse(out);
    return tasks.length;
  }

  it("starts no task without a flow while its setup script is not trusted", async () => {
    await expect(
      bed.run(["task", "new", "Fix the login"]),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringMatching(
        /echo base[\s\S]+nobody trusted yet: \.verdikt\/launch\.sh \(setup script\)\.\nTry: verdikt flow trust --repo platform$/u,
      ),
    });
    await expect(taskCount()).resolves.toBe(0);
  });

  it("refuses an agent too, and opens no question for the person", async () => {
    await bed.createTask({
      id: TASK,
      sessionId: SESSION,
      prompt: "Look after it",
    });
    await expect(
      bed.run(["task", "new", "Fix the login"], {
        actor: { kind: "session", taskId: TASK, sessionId: SESSION },
      }),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining(TRUST),
    });
    expect(bed.questions.open()).toEqual([]);
    await expect(taskCount()).resolves.toBe(1);
  });

  it("starts it once the setup script is trusted by the command it names", async () => {
    await expect(
      bed.run(["flow", "trust", "--repo", "platform"]),
    ).resolves.toMatchObject({
      exit: 0,
      out: 'Trusted the setup script of "platform". To stop trusting every script of "platform": verdikt script revoke platform',
      err: expect.stringContaining("echo base"),
    });
    await expect(bed.run(["flow", "trust"])).resolves.toMatchObject({
      exit: 0,
      out: 'The setup script of "platform" does not wait to be trusted.',
    });
    await expect(
      bed.run(["task", "new", "Fix the login"]),
    ).resolves.toMatchObject({ exit: 0 });
    await expect(taskCount()).resolves.toBe(1);
  });

  it("names the setup script alone in the question of an agent, and prints it with the question", async () => {
    await bed.createTask({
      id: TASK,
      sessionId: SESSION,
      prompt: "Look after it",
    });
    await bed.run(["flow", "trust", "--repo", "platform"], {
      actor: { kind: "session", taskId: TASK, sessionId: SESSION },
    });
    const [question] = bed.questions.open();
    expect(question).toMatchObject({
      action: "run on this device the setup script of",
      subjects: ['"platform"'],
    });
    await expect(
      bed.run(["question", "show", question?.id ?? ""]),
    ).resolves.toMatchObject({ out: expect.stringContaining("echo base") });
  });

  it("names the branch when the script of that branch is the one not trusted", async () => {
    await bed.run(["flow", "trust"]);
    bed.fakes.git.commitBranch({
      root: COMMAND_ROOT,
      ref: "refs/remotes/origin/release",
      commit: BRANCH_COMMIT,
      tree: { [LAUNCH_PATH]: ON_BRANCH, [LAST_PATH]: LAST },
    });
    const trust = [
      "flow",
      "trust",
      "--repo",
      "platform",
      "--branch",
      "refs/remotes/origin/release",
    ];
    const start = [
      "task",
      "new",
      "Fix the login",
      "--branch",
      "origin/release",
    ];
    await expect(bed.run(start)).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining(`verdikt ${trust.join(" ")}`),
    });
    await expect(bed.run(trust)).resolves.toMatchObject({
      exit: 0,
      err: expect.stringContaining("echo branch"),
    });
    await expect(bed.run(start)).resolves.toMatchObject({ exit: 0 });
  });

  it("asks for the setup script with the scripts of a flow, in one line", async () => {
    await expect(bed.run(["task", "new", "/last"])).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining(
        "Try: verdikt flow trust last --repo platform",
      ),
    });
    await bed.run(["flow", "trust", "last", "--repo", "platform"]);
    await expect(bed.run(["task", "new", "/last"])).resolves.toMatchObject({
      exit: 0,
    });
  });

  it("asks nothing for a session of a task that exists", async () => {
    await bed.createTask({
      id: TASK,
      sessionId: SESSION,
      prompt: "Look after it",
    });
    await expect(
      bed.run(["session", "new", "Fix the login", "--task", TASK]),
    ).resolves.toMatchObject({ exit: 0 });
  });

  it("refuses a flow that always sets another label than the task, and names the command that starts it in its own", async () => {
    bed.fakes.git.commitBase({
      root: COMMAND_ROOT,
      commit: BRANCH_COMMIT,
      tree: { ".verdikt/flows/audit.yaml": AUDIT },
    });
    fakeFlowDiskOf(bed.app).put(`${COMMAND_ROOT}/.verdikt/flows`, [
      { name: "audit", text: AUDIT },
    ]);
    await bed.createTask({ id: TASK, sessionId: SESSION, prompt: "Look" });
    await bed.run(["label", "set", "client=acme", "--task", TASK]);

    await expect(
      bed.run(
        [
          "session",
          "new",
          "/audit",
          "--input",
          "note=soon",
          "--agent",
          "claude",
        ],
        {
          actor: { kind: "session", taskId: TASK, sessionId: SESSION },
        },
      ),
    ).resolves.toMatchObject({
      exit: 1,
      err: "/audit sets client=house, but this task has client=acme: the flow needs a task of its own.\nTry: verdikt task new /audit --input note=soon --repo platform --agent claude",
    });

    await expect(
      bed.run(["task", "new", "/audit", "--input", "note=soon"]),
    ).resolves.toMatchObject({ exit: 0 });
    await expect(taskCount()).resolves.toBe(2);
  });

  it.each([
    {
      given: ["/vault", "--input", "token=s3cret", "--input", "note=soon"],
      line: "/vault --input token=<value> --input note=soon",
    },
    { given: ["/vault s3cret"], line: "/vault --input token=<value>" },
  ])(
    "leaves the value of a secret input out of the command it names: $line",
    async ({ given, line }) => {
      fakeFlowDiskOf(bed.app).put(`${COMMAND_ROOT}/.verdikt/flows`, [
        { name: "vault", text: VAULT },
      ]);
      await bed.createTask({ id: TASK, sessionId: SESSION, prompt: "Look" });
      await bed.run(["label", "set", "client=acme", "--task", TASK]);

      const refused = await bed.run(["session", "new", ...given], {
        actor: { kind: "session", taskId: TASK, sessionId: SESSION },
      });

      expect(refused.err).toContain(
        `Try: verdikt task new ${line} --repo platform`,
      );
      expect(refused.err).not.toContain("s3cret");
    },
  );

  it("asks nothing in a repo without a setup script", async () => {
    await bed.addRepo("/code/bare");
    await expect(
      bed.run(["task", "new", "Fix the login", "--repo", "bare"]),
    ).resolves.toMatchObject({ exit: 0 });
    await expect(
      bed.run(["flow", "trust", "--repo", "bare"]),
    ).resolves.toMatchObject({
      exit: 0,
      out: 'The repo "bare" has no setup script.',
    });
  });

  it("says in flow ready that the setup script runs first", async () => {
    await expect(bed.run(["flow", "ready", "last"])).resolves.toMatchObject({
      out: expect.stringContaining(
        "(.verdikt/launch.sh (setup script)): verdikt flow trust last",
      ),
    });
    await bed.run(["flow", "trust", "last"]);
    await expect(bed.run(["flow", "ready", "last"])).resolves.toMatchObject({
      out: expect.stringContaining(
        "The setup script of the repo, .verdikt/launch.sh, runs first.",
      ),
    });
  });

  it("refuses the inputs of a flow without the flow", async () => {
    await expect(
      bed.run(["flow", "trust", "--input", "who=Zoe"]),
    ).resolves.toMatchObject({ exit: 2 });
  });
});
