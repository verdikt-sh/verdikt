import {
  chmod,
  mkdir,
  mkdtemp,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { SCRIPT_MAX_BYTES } from "@repo/core/libs/fs/script-file";
import {
  FAKE_HOME,
  FakeFlowDiskAdapter,
  type FakeScriptEntry,
  type FlowTextInput,
} from "@repo/core/modules/flow/adapters/flow-disk/fake-flow-disk.adapter";
import {
  ABSENT_DIGEST,
  type FlowDiskPort,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import { FsFlowDiskAdapter } from "@repo/core/modules/flow/adapters/flow-disk/fs-flow-disk.adapter";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

interface Disk {
  port: FlowDiskPort;
  root: string;
  home: string;
  write: (
    flowsFolder: string,
    files: readonly FlowTextInput[],
  ) => Promise<void>;
  writeScript: (
    place: string,
    entries: Readonly<Record<string, FakeScriptEntry>>,
  ) => Promise<void>;
  close: () => Promise<void>;
}

async function realDisk(): Promise<Disk> {
  const root = await realpath(await mkdtemp(join(tmpdir(), "verdikt-flows-")));
  return {
    port: new FsFlowDiskAdapter(new FakeLoggerAdapter()),
    root,
    home: process.env.HOME ?? "",
    write: async (flowsFolder, files) => {
      await mkdir(flowsFolder, { recursive: true });
      for (const { name, text, extension = ".yaml" } of files) {
        await writeFile(join(flowsFolder, `${name}${extension}`), text);
      }
    },
    writeScript: async (place, entries) => {
      for (const [path, entry] of Object.entries(entries)) {
        const at = join(place, path);
        await mkdir(dirname(at), { recursive: true });
        if (typeof entry === "string") {
          await writeFile(at, entry);
        } else if ("link" in entry) {
          await symlink(entry.link, at);
        } else {
          await mkdir(at, { recursive: true });
        }
      }
    },
    close: () => rm(root, { recursive: true, force: true }),
  };
}

function fakeDisk(): Promise<Disk> {
  const port = new FakeFlowDiskAdapter();
  return Promise.resolve({
    port,
    root: "/fake/disk",
    home: FAKE_HOME,
    write: (flowsFolder, files) => {
      port.put(flowsFolder, files);
      return Promise.resolve();
    },
    writeScript: (place, entries) => {
      port.putScripts(place, entries);
      return Promise.resolve();
    },
    close: () => Promise.resolve(),
  });
}

const SHIP_FEATURE = [
  "description: From research to a reviewed change",
  "model: opus",
  "permissions: auto",
  "steps:",
  "  - skill: research",
  "    then: goes-on",
  "    effort: high",
  "  - skill: implement",
  "  - bash: pnpm test",
  "",
].join("\n");

const BROKEN = [
  "description: Research, then build",
  "steps:",
  "  - skill: research",
  "    transition: waits: true",
  "  - skill: implement",
  "",
].join("\n");

const TYPO = [
  "description: Research, then build",
  "effort: high",
  "stpes:",
  "  - skill: research",
  "  - skill: implement",
  "",
].join("\n");

function afterPlan(lines: readonly string[]): string {
  return ["steps:", "  - skill: plan", ...lines, ""].join("\n");
}

describe.each([
  ["FsFlowDiskAdapter", realDisk],
  ["FakeFlowDiskAdapter", fakeDisk],
])("%s", (_name, open) => {
  let disk: Disk;

  beforeEach(async () => {
    disk = await open();
  });

  afterEach(async () => {
    await disk.close();
  });

  it("tells the content of a file apart, its absence, and a place no file can take", async () => {
    const place = join(disk.root, "told");
    await disk.writeScript(place, {
      "a.sh": "echo a\n",
      "same.sh": "echo a\n",
      "b.sh": "echo b\n",
      "linked.sh": { link: "a.sh" },
      folder: { folder: true },
    });
    const [a, same, b, absent, folder] = await Promise.all(
      ["a.sh", "same.sh", "b.sh", "missing.sh", "folder"].map((path) =>
        disk.port.digestOf({ place, path }),
      ),
    );

    expect(a).toBe(same);
    expect(b).not.toBe(a);
    expect(absent).toBe(ABSENT_DIGEST);
    expect(folder).toBeNull();
    await expect(
      Promise.all(
        ["a.sh", "missing.sh", "linked.sh", "folder"].map((path) =>
          disk.port.canReplace({ place, path }),
        ),
      ),
    ).resolves.toEqual([true, true, true, false]);
  });

  it("puts nothing over a file the disk holds under a name in another case", async () => {
    const place = join(disk.root, "place");
    await disk.writeScript(place, { "scripts/Run.sh": "echo\n" });
    const path = "scripts/run.sh";
    const { kind } = await disk.port.scriptAt({ place, path });

    await expect(disk.port.canReplace({ place, path })).resolves.toBe(
      kind === "missing",
    );
  });

  it("knows the home folder of the user", () => {
    expect(disk.port.home()).toBe(disk.home);
  });

  it("finds no flow in a folder that does not exist", async () => {
    await expect(disk.port.files(join(disk.root, "nowhere"))).resolves.toEqual(
      [],
    );
  });

  it("reads every flow of a folder by file name, its steps a union by key, waits by default", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [{ name: "ship-feature", text: SHIP_FEATURE }]);

    await expect(disk.port.files(flows)).resolves.toEqual([
      {
        name: "ship-feature",
        file: "ship-feature.yaml",
        problem: null,
        definition: {
          version: 1,
          description: "From research to a reviewed change",
          title: null,
          labels: [],
          model: "opus",
          effort: null,
          permissions: "auto",
          inputs: [],
          onCheckout: false,
          trustTools: null,
          requires: [],
          places: {
            steps: expect.objectContaining({ line: 5 }) as unknown,
            ids: [null, null, null],
            references: [],
          },
          keep: null,
          steps: [
            {
              kind: "skill",
              notify: null,
              confirm: false,
              mcp: [],
              tools: [],
              agent: null,
              foreach: null,
              keep: null,
              state: [],
              budget: null,
              workspace: "shared",
              id: null,
              skill: "research",
              args: null,
              transition: "goes-on",
              model: null,
              effort: "high",
              session: "new",
              outputs: null,
              place: expect.objectContaining({ line: 5 }),
              route: null,
            },
            {
              kind: "skill",
              notify: null,
              confirm: false,
              mcp: [],
              tools: [],
              agent: null,
              foreach: null,
              keep: null,
              state: [],
              budget: null,
              workspace: "shared",
              id: null,
              skill: "implement",
              args: null,
              transition: "waits",
              model: null,
              effort: null,
              session: "new",
              outputs: null,
              place: expect.objectContaining({ line: 8 }),
              route: null,
            },
            {
              kind: "unknown",
              type: "bash",
              place: {
                line: 9,
                column: null,
                excerpt: [
                  { number: 7, text: "    effort: high", mark: null },
                  { number: 8, text: "  - skill: implement", mark: null },
                  {
                    number: 9,
                    text: "  - bash: pnpm test",
                    mark: { start: 4, end: 8 },
                  },
                ],
              },
            },
          ],
        },
      },
    ]);
  });

  it("reports a flow whose YAML is not valid instead of failing, with the parser's words, its line and the lines around it", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [{ name: "broken", text: BROKEN }]);

    await expect(disk.port.files(flows)).resolves.toEqual([
      {
        name: "broken",
        file: "broken.yaml",
        definition: null,
        problem: {
          reason: "The YAML is not valid.",
          cause: "nested mappings are not allowed in compact mappings",
          place: {
            line: 4,
            column: 17,
            excerpt: [
              { number: 2, text: "steps:", mark: null },
              { number: 3, text: "  - skill: research", mark: null },
              {
                number: 4,
                text: "    transition: waits: true",
                mark: { start: 16, end: 27 },
              },
              { number: 5, text: "  - skill: implement", mark: null },
            ],
          },
          step: null,
          files: null,
        },
      },
    ]);
  });

  it("reads task: false as a flow that runs in the checkout, and refuses any other word there", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [
      { name: "here", text: "task: false\nsteps:\n  - skill: tidy\n" },
      { name: "maybe", text: "task: maybe\nsteps:\n  - skill: tidy\n" },
    ]);

    await expect(disk.port.files(flows)).resolves.toMatchObject([
      { name: "here", definition: { onCheckout: true }, problem: null },
      {
        name: "maybe",
        definition: null,
        problem: { place: { line: 1 } },
      },
    ]);
  });

  it("names an unknown key of a flow with the closest known key, and marks it", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [{ name: "typo", text: TYPO }]);

    await expect(disk.port.files(flows)).resolves.toEqual([
      {
        name: "typo",
        file: "typo.yaml",
        definition: null,
        problem: {
          reason: "Unknown key `stpes`. Did you mean `steps`?",
          cause: null,
          place: {
            line: 3,
            column: null,
            excerpt: [
              {
                number: 1,
                text: "description: Research, then build",
                mark: null,
              },
              { number: 2, text: "effort: high", mark: null },
              { number: 3, text: "stpes:", mark: { start: 0, end: 5 } },
              { number: 4, text: "  - skill: research", mark: null },
              { number: 5, text: "  - skill: implement", mark: null },
            ],
          },
          step: null,
          files: null,
        },
      },
    ]);
  });

  it("names an unknown key of a step with the closest key a step knows", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [
      {
        name: "odd",
        text: "steps:\n  - skill: research\n    thne: goes-on\n",
      },
    ]);

    const [file] = await disk.port.files(flows);

    expect(file?.problem?.reason).toBe(
      "Unknown key `thne`. Did you mean `then`?",
    );
    expect(file?.problem?.place?.line).toBe(3);
  });

  it("reads keep: on a flow and on a step, and the state: paths of a step, and refuses a state: path that leaves the worktree", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [
      {
        name: "tried",
        text: [
          "keep: none",
          "steps:",
          "  - run: ./scripts/try.sh",
          "    id: try",
          '    foreach: "careful\\nterse"',
          "    keep: artifacts",
          "    state: [.cache/notes.json, ' data/db.sqlite ']",
          "  - choose: ${{ steps.try.outputs }}",
          "    ask: Which one goes on?",
          "",
        ].join("\n"),
      },
      {
        name: "outside",
        text: "steps:\n  - skill: research\n    state: [../secrets.env]\n",
      },
    ]);

    const files = await disk.port.files(flows);
    const tried = files.find(({ name }) => name === "tried");
    const outside = files.find(({ name }) => name === "outside");

    expect(tried?.problem).toBeNull();
    expect(tried?.definition?.keep).toBe("none");
    expect(tried?.definition?.steps[0]).toMatchObject({
      keep: "artifacts",
      state: [".cache/notes.json", "data/db.sqlite"],
    });
    expect(outside?.problem?.reason).toBe(
      "The flow is not valid at steps.0.state.0: a state: path is relative and stays inside the worktree.",
    );
  });

  it("reads the budget of a skill step and of a run step, minutes, tokens or both, and refuses a budget below 1 or with no limit", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [
      {
        name: "budgeted",
        text: [
          "steps:",
          "  - skill: implement",
          "    id: try",
          '    foreach: "careful\\nterse"',
          "    budget: { minutes: 30, tokens: 400000 }",
          "  - run: ./scripts/try.sh",
          "    id: check",
          '    foreach: "fast\\nslow"',
          "    budget: { minutes: 5 }",
          "  - skill: review",
          "",
        ].join("\n"),
      },
      {
        name: "zero",
        text: "steps:\n  - skill: research\n    budget: { tokens: 0 }\n",
      },
      {
        name: "empty",
        text: "steps:\n  - skill: research\n    budget: {}\n",
      },
    ]);

    const files = await disk.port.files(flows);
    const of = (name: string) => files.find((file) => file.name === name);

    expect(of("budgeted")?.problem).toBeNull();
    expect(
      of("budgeted")?.definition?.steps.map((step) =>
        step.kind === "skill" || step.kind === "script" ? step.budget : null,
      ),
    ).toEqual([
      { minutes: 30, tokens: 400_000 },
      { minutes: 5, tokens: null },
      null,
    ]);
    expect(of("zero")?.problem?.reason).toBe(
      "The flow is not valid at steps.0.budget.tokens: budget: tokens: is above 0.",
    );
    expect(of("empty")?.problem?.reason).toBe(
      "The flow is not valid at steps.0.budget: budget: holds minutes:, tokens: or both.",
    );
  });

  it("names an unknown key with no known key close to it, without a guess", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [
      {
        name: "odd",
        text: "audience: everyone\nsteps:\n  - skill: research\n",
      },
    ]);

    const [file] = await disk.port.files(flows);

    expect(file?.problem?.reason).toBe("Unknown key `audience`.");
  });

  it("reports a step with no skill as a file problem, with its line, not as an unknown type", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [
      {
        name: "noskill",
        text: "steps:\n  - skill: research\n  - model: haiku\n    then: goes-on\n",
      },
    ]);

    await expect(disk.port.files(flows)).resolves.toEqual([
      {
        name: "noskill",
        file: "noskill.yaml",
        definition: null,
        problem: {
          reason: "Step 2 has no skill.",
          cause: null,
          place: {
            line: 3,
            column: null,
            excerpt: [
              { number: 1, text: "steps:", mark: null },
              { number: 2, text: "  - skill: research", mark: null },
              {
                number: 3,
                text: "  - model: haiku",
                mark: { start: 4, end: 16 },
              },
              { number: 4, text: "    then: goes-on", mark: null },
            ],
          },
          step: null,
          files: null,
        },
      },
    ]);
  });

  it("reports a step with only settings, or with nothing, as a step with no skill", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [
      { name: "inline", text: "steps: [ { model: haiku } ]\n" },
      { name: "empty", text: "steps:\n  - skill: research\n  - {}\n" },
    ]);

    const files = await disk.port.files(flows);

    expect(
      files.map(({ name, problem }) => [
        name,
        problem?.reason,
        problem?.place?.line,
      ]),
    ).toEqual(
      expect.arrayContaining([
        ["inline", "Step 1 has no skill.", 1],
        ["empty", "Step 2 has no skill.", 3],
      ]),
    );
  });

  it("reports a flow that does not follow the shape, with where and its line", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [
      {
        name: "odd",
        text: "steps:\n  - skill: research\n    then: later\n",
      },
    ]);

    const [file] = await disk.port.files(flows);

    expect(file?.definition).toBeNull();
    expect(file?.problem?.reason).toMatch(
      /^The flow is not valid at steps\.0\.then:/u,
    );
    expect(file?.problem?.place?.line).toBe(3);
  });

  it("reads a step's args, trimmed, and keeps $ARGUMENTS as written", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [
      {
        name: "rpi-flow",
        text: [
          "steps:",
          "  - skill: rpi",
          '    args: "  create-research-questions. $ARGUMENTS  "',
          "  - skill: rpi",
          "    args: create-research",
          "",
        ].join("\n"),
      },
    ]);

    const [file] = await disk.port.files(flows);

    expect(file?.problem).toBeNull();
    expect(
      file?.definition?.steps.map((step) =>
        step.kind === "skill" ? step.args : null,
      ),
    ).toEqual(["create-research-questions. $ARGUMENTS", "create-research"]);
  });

  it("reports an empty or non-string args as a problem of its step, with its line", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [
      {
        name: "blank",
        text: 'steps:\n  - skill: rpi\n    args: "  "\n',
      },
      {
        name: "listed",
        text: "steps:\n  - skill: rpi\n    args: [create-research]\n",
      },
    ]);

    const files = await disk.port.files(flows);

    expect(
      files.map(({ name, definition, problem }) => [
        name,
        definition,
        problem?.reason.startsWith("The flow is not valid at steps.0.args:"),
        problem?.place?.line,
      ]),
    ).toEqual(
      expect.arrayContaining([
        ["blank", null, true, 3],
        ["listed", null, true, 3],
      ]),
    );
  });

  it("reads the id a step is given, trimmed", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [
      {
        name: "named",
        text: 'steps:\n  - skill: rpi\n    id: " plan "\n  - skill: rpi\n',
      },
    ]);

    const [file] = await disk.port.files(flows);

    expect(file?.problem).toBeNull();
    expect(
      file?.definition?.steps.map((step) =>
        step.kind === "skill" ? step.id : null,
      ),
    ).toEqual(["plan", null]);
  });

  it("reads the session a step starts in, new by default", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [
      {
        name: "kept",
        text: afterPlan([
          "  - skill: review",
          "    session: reuse",
          "  - skill: explore",
          "    session: fork",
          "  - skill: ship",
          "    session: new",
        ]),
      },
    ]);

    const [file] = await disk.port.files(flows);

    expect(file?.problem).toBeNull();
    expect(
      file?.definition?.steps.map((step) =>
        step.kind === "skill" ? step.session : null,
      ),
    ).toEqual(["new", "reuse", "fork", "new"]);
  });

  it("reports a session that is not new, reuse or fork, and a session: on a run: step, at its line", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [
      {
        name: "unknown",
        text: afterPlan(["  - skill: review", "    session: keep"]),
      },
      {
        name: "script",
        text: afterPlan(["  - run: ./check.sh", "    session: reuse"]),
      },
    ]);

    const files = await disk.port.files(flows);

    expect(
      files.map(({ name, problem }) => [
        name,
        problem?.reason,
        problem?.place?.line,
      ]),
    ).toEqual(
      expect.arrayContaining([
        [
          "unknown",
          'The flow is not valid at steps.1.session: Invalid option: expected one of "new"|"reuse"|"fork".',
          4,
        ],
        [
          "script",
          "The flow is not valid at steps.1.run: a run: step has no conversation and takes no session:.",
          3,
        ],
      ]),
    );
  });

  it("reads the MCP servers a skill step gets, none by default", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [
      {
        name: "tools",
        text: afterPlan(["  - skill: triage", "    mcp: [linear, sentry]"]),
      },
    ]);

    const [file] = await disk.port.files(flows);

    expect(file?.problem).toBeNull();
    expect(
      file?.definition?.steps.map((step) =>
        step.kind === "skill" ? step.mcp : null,
      ),
    ).toEqual([[], ["linear", "sentry"]]);
  });

  it("refuses mcp: on a run:, an ask: or a choose: step, and a server named twice, at its line", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [
      {
        name: "script",
        text: afterPlan(["  - run: ./check.sh", "    mcp: [linear]"]),
      },
      {
        name: "asked",
        text: afterPlan(["  - ask: Which issue?", "    mcp: [linear]"]),
      },
      {
        name: "twice",
        text: afterPlan(["  - skill: triage", "    mcp: [linear, linear]"]),
      },
    ]);

    const files = await disk.port.files(flows);

    expect(
      files.map(({ name, problem }) => [
        name,
        problem?.reason,
        problem?.place?.line,
      ]),
    ).toEqual(
      expect.arrayContaining([
        [
          "script",
          "The flow is not valid at steps.1.run: a run: step has no agent and takes no mcp:.",
          3,
        ],
        [
          "asked",
          "The flow is not valid at steps.1.mcp: an ask: step takes only id:, fields:, notify:, next: and max:.",
          4,
        ],
        [
          "twice",
          "The flow is not valid at steps.1.mcp: an MCP server is named once.",
          4,
        ],
      ]),
    );
  });

  it("reads the agent a skill step names, none by default, a judge and a foreach: step too", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [
      {
        name: "agents",
        text: afterPlan([
          "  - skill: review",
          "    agent: codex",
          "    foreach: '[a, b]'",
          "  - skill: judge",
          "    agent: claude",
        ]),
      },
    ]);

    const [file] = await disk.port.files(flows);

    expect(file?.problem).toBeNull();
    expect(
      file?.definition?.steps.map((step) =>
        step.kind === "skill" ? step.agent : null,
      ),
    ).toEqual([null, "codex", "claude"]);
  });

  it("refuses an unknown agent with the one it is closest to, agent: on a run: step, and an agent that is not text, at its line", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [
      {
        name: "typo",
        text: afterPlan(["  - skill: review", "    agent: codx"]),
      },
      {
        name: "far",
        text: afterPlan(["  - skill: review", "    agent: gemini"]),
      },
      {
        name: "script",
        text: afterPlan(["  - run: ./check.sh", "    agent: codex"]),
      },
      {
        name: "number",
        text: afterPlan(["  - skill: review", "    agent: 3"]),
      },
    ]);

    const files = await disk.port.files(flows);

    expect(
      files.map(({ name, problem }) => [
        name,
        problem?.reason,
        problem?.place?.line,
      ]),
    ).toEqual(
      expect.arrayContaining([
        [
          "typo",
          "Unknown agent `codx`. Did you mean `codex`? Agents: claude, codex, grok.",
          4,
        ],
        ["far", "Unknown agent `gemini`. Agents: claude, codex, grok.", 4],
        [
          "script",
          "The flow is not valid at steps.1.run: a run: step has no agent and takes no agent:.",
          3,
        ],
        [
          "number",
          "The flow is not valid at steps.1.agent: Invalid input: expected string, received number.",
          4,
        ],
      ]),
    );
  });

  it("reports an id that is empty, holds a space or starts with __ as a problem of its step, with its line", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [
      { name: "empty", text: 'steps:\n  - skill: rpi\n    id: ""\n' },
      { name: "spaced", text: "steps:\n  - skill: rpi\n    id: the plan\n" },
      { name: "reserved", text: "steps:\n  - skill: rpi\n    id: __plan\n" },
    ]);

    const files = await disk.port.files(flows);

    expect(
      files.map(({ name, definition, problem }) => [
        name,
        definition,
        problem?.reason,
        problem?.place?.line,
      ]),
    ).toEqual(
      expect.arrayContaining([
        [
          "empty",
          null,
          "The flow is not valid at steps.0.id: a step id is not empty.",
          3,
        ],
        [
          "spaced",
          null,
          "The flow is not valid at steps.0.id: a step id has no space.",
          3,
        ],
        [
          "reserved",
          null,
          "The flow is not valid at steps.0.id: a step id does not start with __.",
          3,
        ],
      ]),
    );
  });

  it("names a misspelt args with the step's key it is closest to", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [
      {
        name: "odd",
        text: "steps:\n  - skill: rpi\n    arg: create-research\n",
      },
    ]);

    const [file] = await disk.port.files(flows);

    expect(file?.problem?.reason).toBe(
      "Unknown key `arg`. Did you mean `args`?",
    );
    expect(file?.problem?.place?.line).toBe(3);
  });

  it("reads a .yml file like a .yaml one, and keeps its file name", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [
      {
        name: "ship",
        text: "steps:\n  - skill: research\n",
        extension: ".yml",
      },
    ]);

    const files = await disk.port.files(flows);

    expect(
      files.map(({ name, file, problem }) => ({ name, file, problem })),
    ).toEqual([{ name: "ship", file: "ship.yml", problem: null }]);
  });

  it("reads both files when a flow has a .yaml and a .yml one", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [
      { name: "review", text: "steps: []\n" },
      { name: "review", text: "steps: []\n", extension: ".yml" },
    ]);

    const files = await disk.port.files(flows);

    expect(files.map((file) => file.file).toSorted()).toEqual([
      "review.yaml",
      "review.yml",
    ]);
  });

  it("reads an empty file as a flow with no step", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [{ name: "empty", text: "" }]);

    await expect(disk.port.files(flows)).resolves.toEqual([
      {
        name: "empty",
        file: "empty.yaml",
        problem: null,
        definition: {
          version: 1,
          description: null,
          title: null,
          labels: [],
          model: null,
          effort: null,
          permissions: null,
          inputs: [],
          onCheckout: false,
          trustTools: null,
          requires: [],
          places: { steps: null, ids: [], references: [] },
          keep: null,
          steps: [],
        },
      },
    ]);
  });

  it("keeps the very text of a flow that trusts its tools, and nothing for one that does not", () => {
    const read = (line: string) =>
      disk.port.parsed({ file: "ship.yaml", text: `${line}${SHIP_FEATURE}` })
        ?.definition?.trustTools;

    expect(read("trust-tools: true\n")).toEqual({
      text: `trust-tools: true\n${SHIP_FEATURE}`,
    });
    expect(read("trust-tools: false\n")).toBeNull();
    expect(read("")).toBeNull();
    expect(read('trust-tools: "true"\n')).toBeUndefined();
  });

  it("reads a flow from a text it is given, like the same file on disk, and refuses a name that is not a flow file", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [{ name: "ship", text: SHIP_FEATURE }]);
    const [onDisk] = await disk.port.files(flows);

    expect(disk.port.parsed({ file: "ship.yaml", text: SHIP_FEATURE })).toEqual(
      onDisk,
    );
    expect(disk.port.parsed({ file: "notes.md", text: "" })).toBeNull();
  });

  it("gives the text of each step as the file writes it, in file order, and none for a file that does not read", () => {
    const text = [
      "description: Ship it",
      "steps:",
      "  - skill: plan",
      "    args: small",
      "  # checks first",
      "  - run: scripts/check.sh",
      "    next: end",
      "",
      "  - ask: Go on?",
      "",
    ].join("\n");

    expect(disk.port.stepTexts({ file: "ship.yaml", text })).toEqual([
      "  - skill: plan\n    args: small",
      "  - run: scripts/check.sh\n    next: end",
      "  - ask: Go on?",
    ]);
    expect(
      disk.port.stepTexts({ file: "ship.yaml", text: "steps: [\n" }),
    ).toEqual([]);
    expect(
      disk.port.stepTexts({ file: "ship.yaml", text: "steps:\n" }),
    ).toEqual([]);
  });

  it("reads a run: step, its path normalised, its timeout, and its place the run: line, and the commands the flow requires", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [
      {
        name: "check",
        text: [
          "requires: [jq, gh]",
          "steps:",
          "  - skill: plan",
          "  - run: ./scripts/./check.sh",
          "    id: gate",
          "    timeout: 90s",
          "  - run: ./scripts/lint.sh",
          "",
        ].join("\n"),
      },
    ]);

    const [file] = await disk.port.files(flows);
    const steps = file?.definition?.steps ?? [];

    expect(file?.problem).toBeNull();
    expect(file?.definition?.requires).toEqual(["jq", "gh"]);
    expect(steps.slice(1)).toEqual([
      {
        kind: "script",
        notify: null,
        confirm: false,
        foreach: null,
        keep: null,
        state: [],
        budget: null,
        workspace: "shared",
        id: "gate",
        path: "scripts/check.sh",
        timeoutMs: 90_000,
        place: expect.objectContaining({ line: 4 }),
        outputs: null,
        route: null,
        secrets: [],
      },
      {
        kind: "script",
        notify: null,
        confirm: false,
        foreach: null,
        keep: null,
        state: [],
        budget: null,
        workspace: "shared",
        id: null,
        path: "scripts/lint.sh",
        timeoutMs: 600_000,
        place: expect.objectContaining({ line: 7 }),
        outputs: null,
        route: null,
        secrets: [],
      },
    ]);
  });

  it("reads a choose: step asked of a person, suggested or answered by a judge, and relayed by a notify: script", async () => {
    const flows = join(disk.root, "flows");
    const variants = [
      "steps:",
      "  - skill: plan",
      "  - skill: implement",
      "    id: build",
      "    foreach: claude codex",
      "  - skill: judge",
      "    id: judge",
    ];
    await disk.write(flows, [
      {
        name: "asked",
        text: [
          ...variants,
          "  - choose: ${{ steps.build.outputs }}",
          "    id: pick",
          "    ask: Which one goes on?",
          "    suggest: ${{ steps.judge.outputs }}",
          "    notify:",
          "      run: ./scripts/./slack.sh",
          "      with: { channel: '#ship' }",
          "      secrets: [SLACK_WEBHOOK]",
          "",
        ].join("\n"),
      },
      {
        name: "judged",
        text: [
          ...variants,
          "  - choose: ${{ steps.build.outputs }}",
          "    answer: ${{ steps.judge.outputs.winner }}",
          "",
        ].join("\n"),
      },
    ]);

    const files = await disk.port.files(flows);
    const stepOf = (name: string) =>
      files.find((file) => file.name === name)?.definition?.steps[3];

    expect(files.map(({ problem }) => problem)).toEqual([null, null]);
    expect(stepOf("asked")).toEqual({
      kind: "choose",
      id: "pick",
      variants: "build",
      question: "Which one goes on?",
      judge: { step: "judge", key: null },
      decides: false,
      notify: {
        path: "scripts/slack.sh",
        with: { channel: "#ship" },
        secrets: ["SLACK_WEBHOOK"],
      },
      place: expect.objectContaining({ line: 8 }),
      route: null,
    });
    expect(stepOf("judged")).toMatchObject({
      kind: "choose",
      question: null,
      judge: { step: "judge", key: "winner" },
      decides: true,
      notify: null,
    });
  });

  it("refuses a choose: step nobody answers, a judge that answers beside a person, a notify: on a step that asks nothing, and one on an ask with a required field", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [
      {
        name: "nobody",
        text: afterPlan(["  - choose: ${{ steps.plan.outputs }}"]),
      },
      {
        name: "both",
        text: afterPlan([
          "  - choose: ${{ steps.plan.outputs }}",
          "    ask: Which one?",
          "    answer: ${{ steps.plan.outputs }}",
        ]),
      },
      {
        name: "silent",
        text: afterPlan(["  - run: ./check.sh", "    notify: ./slack.sh"]),
      },
      {
        name: "relayed",
        text: afterPlan([
          "  - run: ./check.sh",
          "    confirm: true",
          "    notify: ./slack.sh",
        ]),
      },
      {
        name: "filled",
        text: afterPlan([
          "  - ask: Which size?",
          "    fields:",
          "      size: { type: choice, options: [small, large], required: true }",
          "    notify: ./slack.sh",
        ]),
      },
    ]);

    const files = await disk.port.files(flows);
    const reasonOf = (name: string) =>
      files.find((file) => file.name === name)?.problem?.reason ?? null;

    expect(reasonOf("nobody")).toContain(
      "a choose: step asks a person with ask:, or lets a judge choose with answer:",
    );
    expect(reasonOf("both")).toContain(
      "answer: lets the judge choose alone, so a choose: step with it has no ask:",
    );
    expect(reasonOf("silent")).toContain(
      "notify: relays a question: a skill:, run: or tool: step takes it with confirm: true",
    );
    expect(reasonOf("filled")).toContain(
      "notify: relays no fields, so an ask: with a required field takes no notify:",
    );
    expect(reasonOf("relayed")).toBeNull();
    expect(
      files.find((file) => file.name === "relayed")?.definition?.steps[1],
    ).toMatchObject({
      confirm: true,
      notify: { path: "slack.sh", with: {}, secrets: [] },
    });
  });

  it("reads the secrets a run: step names, and refuses them on an agent step, a name that is not an environment variable, or a name twice", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [
      {
        name: "notify",
        text: afterPlan([
          "  - run: ./notify.sh",
          "    secrets: [SLACK_BOT_TOKEN, SLACK_APP_TOKEN]",
        ]),
      },
      {
        name: "agent",
        text: [
          "steps:",
          "  - skill: plan",
          "    secrets: [SLACK_BOT_TOKEN]",
          "",
        ].join("\n"),
      },
      {
        name: "lower",
        text: afterPlan(["  - run: ./notify.sh", "    secrets: [slack-token]"]),
      },
      {
        name: "twice",
        text: afterPlan([
          "  - run: ./notify.sh",
          "    secrets: [TOKEN, TOKEN]",
        ]),
      },
    ]);

    const files = await disk.port.files(flows);
    const notify = files.find(({ name }) => name === "notify");

    expect(notify?.problem).toBeNull();
    expect(notify?.definition?.steps[1]).toEqual(
      expect.objectContaining({
        kind: "script",
        notify: null,
        confirm: false,
        foreach: null,
        secrets: ["SLACK_BOT_TOKEN", "SLACK_APP_TOKEN"],
      }),
    );
    expect(
      files
        .filter(({ name }) => name !== "notify")
        .map(({ name, problem }) => [
          name,
          problem?.reason,
          problem?.place?.line,
        ]),
    ).toEqual(
      expect.arrayContaining([
        [
          "agent",
          "The flow is not valid at steps.0.secrets: an agent step never gets a secret: give its tool the secret instead.",
          3,
        ],
        [
          "lower",
          "The flow is not valid at steps.1.secrets.0: a secret is named like an environment variable, such as SLACK_BOT_TOKEN.",
          4,
        ],
        [
          "twice",
          "The flow is not valid at steps.1.secrets: a step names each secret once.",
          4,
        ],
      ]),
    );
  });

  it("reads the foreach: list of a skill or run: step, one item at a time, and refuses max_parallel: other than 1 or without foreach:", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [
      {
        name: "upgrade",
        text: afterPlan([
          "  - skill: upgrade",
          "    foreach: ${{ steps.plan.outputs.packages }}",
          "    args: ${{ item }}",
          "    max_parallel: 1",
          "  - run: ./bump.sh",
          "    foreach: ${{ inputs.packages }}",
        ]),
      },
      {
        name: "parallel",
        text: afterPlan([
          "  - skill: upgrade",
          "    foreach: ${{ inputs.packages }}",
          "    max_parallel: 3",
        ]),
      },
      {
        name: "alone",
        text: afterPlan(["  - run: ./bump.sh", "    max_parallel: 1"]),
      },
      {
        name: "empty",
        text: afterPlan(["  - skill: upgrade", '    foreach: " "']),
      },
    ]);

    const files = await disk.port.files(flows);
    const upgrade = files.find(({ name }) => name === "upgrade");

    expect(upgrade?.problem).toBeNull();
    expect(
      upgrade?.definition?.steps.map((step) =>
        step.kind === "skill" || step.kind === "script" ? step.foreach : null,
      ),
    ).toEqual([
      null,
      "${{ steps.plan.outputs.packages }}",
      "${{ inputs.packages }}",
    ]);
    expect(
      files
        .filter(({ name }) => name !== "upgrade")
        .map(({ name, problem }) => [name, problem?.reason]),
    ).toEqual(
      expect.arrayContaining([
        [
          "parallel",
          "The flow is not valid at steps.1.max_parallel: max_parallel: is 1: the items of a foreach: step run one after the other.",
        ],
        [
          "alone",
          "The flow is not valid at steps.1.max_parallel: max_parallel: goes with a foreach: list.",
        ],
        [
          "empty",
          "The flow is not valid at steps.1.foreach: a foreach: list is not empty.",
        ],
      ]),
    );
  });

  it("reads a foreach: written as a YAML list, of texts and of objects, and refuses an empty one or an empty item", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [
      {
        name: "list",
        text: afterPlan([
          "  - skill: upgrade",
          "    foreach: [api, 2]",
          "  - skill: upgrade",
          "    foreach:",
          "      - label: careful",
          "        model: opus",
          "        budget: { minutes: 30 }",
          "      - label: terse",
          "        args: Say ${{ steps.plan.outputs.packages }}",
        ]),
      },
      {
        name: "empty",
        text: afterPlan(["  - skill: upgrade", "    foreach: []"]),
      },
      {
        name: "hole",
        text: afterPlan(["  - skill: upgrade", "    foreach:", "      -"]),
      },
    ]);

    const files = await disk.port.files(flows);
    const list = files.find(({ name }) => name === "list");

    expect(list?.problem).toBeNull();
    expect(
      list?.definition?.steps.map((step) =>
        step.kind === "skill" ? step.foreach : null,
      ),
    ).toEqual([
      null,
      '["api",2]',
      '[{"label":"careful","model":"opus","budget":{"minutes":30}},{"label":"terse","args":"Say ${{ steps.plan.outputs.packages }}"}]',
    ]);
    expect(
      files
        .filter(({ name }) => name !== "list")
        .map(({ name, problem }) => [name, problem?.reason]),
    ).toEqual(
      expect.arrayContaining([
        [
          "empty",
          "The flow is not valid at steps.1.foreach: a foreach: list is not empty.",
        ],
        [
          "hole",
          "The flow is not valid at steps.1.foreach.0: a foreach: item is text or a set of fields.",
        ],
      ]),
    );
  });

  it("reads the workspace: of a foreach: step, shared by default, merge: winner on a choose:, and refuses own without foreach:, with max_parallel: or with a session that goes on", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [
      {
        name: "lanes",
        text: afterPlan([
          "  - run: ./bump.sh",
          "    id: parts",
          "    foreach: api web",
          "    workspace: own",
          "  - run: ./bump.sh",
          "    foreach: api web",
          "  - choose: ${{ steps.parts.outputs }}",
          "    ask: Which one goes on?",
          "    merge: winner",
        ]),
      },
      {
        name: "alone",
        text: afterPlan(["  - run: ./bump.sh", "    workspace: own"]),
      },
      {
        name: "parallel",
        text: afterPlan([
          "  - run: ./bump.sh",
          "    foreach: api web",
          "    workspace: own",
          "    max_parallel: 1",
        ]),
      },
      {
        name: "reused",
        text: afterPlan([
          "  - skill: upgrade",
          "    foreach: api web",
          "    workspace: own",
          "    session: reuse",
        ]),
      },
      {
        name: "unknown",
        text: afterPlan([
          "  - run: ./bump.sh",
          "    foreach: api web",
          "    workspace: mine",
        ]),
      },
      {
        name: "merged",
        text: afterPlan([
          "  - run: ./bump.sh",
          "    id: parts",
          "    foreach: api web",
          "    workspace: own",
          "  - choose: ${{ steps.parts.outputs }}",
          "    ask: Which one goes on?",
          "    merge: all",
        ]),
      },
    ]);

    const files = await disk.port.files(flows);
    const lanes = files.find(({ name }) => name === "lanes");

    expect(lanes?.problem).toBeNull();
    expect(
      lanes?.definition?.steps.map((step) =>
        step.kind === "skill" || step.kind === "script"
          ? step.workspace
          : step.kind,
      ),
    ).toEqual(["shared", "own", "shared", "choose"]);
    expect(
      files
        .filter(({ name }) => name !== "lanes")
        .map(({ name, problem }) => [name, problem?.reason]),
    ).toEqual(
      expect.arrayContaining([
        [
          "alone",
          "The flow is not valid at steps.1.workspace: workspace: own gives each item of a foreach: list its own worktree, so it goes with a foreach: list.",
        ],
        [
          "parallel",
          "The flow is not valid at steps.1.workspace: workspace: own runs every item at once, each in its own worktree, so the step has no max_parallel:.",
        ],
        [
          "reused",
          "The flow is not valid at steps.1.workspace: workspace: own starts each item in a new worktree, so its session: is new.",
        ],
        [
          "unknown",
          "The flow is not valid at steps.1.workspace: workspace: is shared or own.",
        ],
        [
          "merged",
          "The flow is not valid at steps.2.merge: a choose: step keeps one variant, so its merge: is winner.",
        ],
      ]),
    );
  });

  it("reads a merge: all step that joins every lane, its resolve: as always or as an agent, a model and an effort, and refuses another merge: value, agent or effort", async () => {
    const flows = join(disk.root, "flows");
    const parts = [
      "  - run: ./bump.sh",
      "    id: parts",
      "    foreach: api web",
      "    workspace: own",
    ];
    await disk.write(flows, [
      {
        name: "plain",
        text: afterPlan([...parts, "  - merge: all", "    id: join"]),
      },
      {
        name: "always",
        text: afterPlan([...parts, "  - merge: all", "    resolve: always"]),
      },
      {
        name: "tuned",
        text: afterPlan([
          ...parts,
          "  - merge: all",
          "    resolve:",
          "      model: opus",
          "      effort: high",
          "      always: true",
        ]),
      },
      {
        name: "effort",
        text: afterPlan([
          ...parts,
          "  - merge: all",
          "    resolve:",
          "      effort: loud",
        ]),
      },
      {
        name: "agent",
        text: afterPlan([
          ...parts,
          "  - merge: all",
          "    resolve: { agent: codex }",
        ]),
      },
      {
        name: "unknown-agent",
        text: afterPlan([
          ...parts,
          "  - merge: all",
          "    resolve: { agent: codx }",
        ]),
      },
      {
        name: "value",
        text: afterPlan([...parts, "  - merge: some"]),
      },
      {
        name: "other",
        text: afterPlan([...parts, "  - merge: all", "    foreach: api web"]),
      },
    ]);

    const files = await disk.port.files(flows);
    const stepOf = (name: string) =>
      files.find((file) => file.name === name)?.definition?.steps[2];

    expect(stepOf("plain")).toMatchObject({
      kind: "merge",
      id: "join",
      resolve: { agent: null, model: null, effort: "medium", always: false },
    });
    expect(stepOf("always")).toMatchObject({
      kind: "merge",
      id: null,
      resolve: { agent: null, model: null, effort: "medium", always: true },
    });
    expect(stepOf("agent")).toMatchObject({
      resolve: {
        agent: "codex",
        model: null,
        effort: "medium",
        always: false,
      },
    });
    expect(
      files.find(({ name }) => name === "unknown-agent")?.problem?.reason,
    ).toContain("Unknown agent `codx`. Did you mean `codex`?");
    expect(stepOf("tuned")).toMatchObject({
      resolve: { agent: null, model: "opus", effort: "high", always: true },
    });
    expect(
      files
        .filter(({ problem }) => problem !== null)
        .map(({ name, problem }) => [name, problem?.reason]),
    ).toEqual(
      expect.arrayContaining([
        [
          "effort",
          expect.stringContaining(
            "The flow is not valid at steps.2.resolve.effort:",
          ),
        ],
        [
          "value",
          "The flow is not valid at steps.2.merge: merge: is all on a merge step, which keeps every lane, or winner on a choose: step.",
        ],
        [
          "other",
          "The flow is not valid at steps.2.foreach: a merge: step takes only id:, merge:, resolve:, next: and max:.",
        ],
      ]),
    );
  });

  it("reports a requires: on a step, or a command of requires: that is empty, at its line", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [
      {
        name: "on-step",
        text: afterPlan(["  - run: ./check.sh", "    requires: [jq]"]),
      },
      {
        name: "empty",
        text: [
          "requires:",
          "  - jq",
          "  - ' '",
          "steps:",
          "  - skill: plan",
          "",
        ].join("\n"),
      },
    ]);

    const files = await disk.port.files(flows);

    expect(
      files.map(({ name, problem }) => [
        name,
        problem?.reason,
        problem?.place?.line,
      ]),
    ).toEqual(
      expect.arrayContaining([
        ["on-step", "Unknown key `requires`.", 4],
        [
          "empty",
          "The flow is not valid at requires.1: a command of requires: is not empty.",
          3,
        ],
      ]),
    );
  });

  it("reports a run: path absolute, climbing out, without ./, a then: or a bad timeout, at the run: line", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [
      { name: "absolute", text: afterPlan(["  - run: /bin/check"]) },
      { name: "out", text: afterPlan(["  - run: ./../check.sh"]) },
      { name: "bare", text: afterPlan(["  - run: check.sh"]) },
      {
        name: "then",
        text: afterPlan(["  - run: ./check.sh", "    then: waits"]),
      },
      {
        name: "slow",
        text: afterPlan(["  - run: ./check.sh", "    timeout: 25h"]),
      },
      {
        name: "spelt",
        text: afterPlan(["  - run: ./check.sh", "    timeout: 10 minutes"]),
      },
    ]);

    const files = await disk.port.files(flows);

    expect(
      files.map(({ name, problem }) => [
        name,
        problem?.reason,
        problem?.place?.line,
      ]),
    ).toEqual(
      expect.arrayContaining([
        [
          "absolute",
          "The flow is not valid at steps.1.run: a run: path is relative to the flow's folder, not absolute.",
          3,
        ],
        [
          "out",
          "The flow is not valid at steps.1.run: a run: path stays inside the flow's folder, with no .. in it.",
          3,
        ],
        [
          "bare",
          "The flow is not valid at steps.1.run: a run: path starts with ./.",
          3,
        ],
        [
          "then",
          "The flow is not valid at steps.1.run: a run: step goes on by itself and has no then:.",
          3,
        ],
        [
          "slow",
          "The flow is not valid at steps.1.run: a timeout is 90s, 10m or 2h, from 1s to 24h.",
          3,
        ],
        [
          "spelt",
          "The flow is not valid at steps.1.run: a timeout is 90s, 10m or 2h, from 1s to 24h.",
          3,
        ],
      ]),
    );
  });

  it("tells a script file from a link, a missing path or a folder, without following a link", async () => {
    const place = join(disk.root, "repo");
    await disk.writeScript(place, {
      "scripts/check.sh": "echo ok",
      "scripts/linked.sh": { link: "check.sh" },
      "scripts/folder": { folder: true },
    });

    const kinds = await Promise.all(
      [
        "scripts/check.sh",
        "scripts/linked.sh",
        "scripts/none.sh",
        "scripts/folder",
      ].map(async (path) => (await disk.port.scriptAt({ place, path })).kind),
    );

    expect(kinds).toEqual(["file", "link", "missing", "other"]);
  });

  it("reads a script's bytes, and refuses a link or a script over its size", async () => {
    const place = join(disk.root, "repo");
    await disk.writeScript(place, {
      "check.sh": "echo ok",
      "linked.sh": { link: "check.sh" },
      "big.sh": "x".repeat(SCRIPT_MAX_BYTES + 1),
    });

    const read = await disk.port.readScript({ place, path: "check.sh" });

    expect(read.kind).toBe("file");
    expect(
      read.kind === "file" ? new TextDecoder().decode(read.bytes) : null,
    ).toBe("echo ok");
    await expect(
      disk.port.readScript({ place, path: "linked.sh" }),
    ).resolves.toEqual({ kind: "link" });
    await expect(
      disk.port.readScript({ place, path: "big.sh" }),
    ).resolves.toEqual({ kind: "too-big" });
    await expect(
      disk.port.readScript({ place, path: "none.sh" }),
    ).resolves.toEqual({ kind: "missing" });
  });

  it("creates an empty file and the folders above it, and never replaces what is there", async () => {
    const place = join(disk.root, "repo");
    await disk.write(join(place, ".verdikt/flows"), [
      { name: "ship", text: "steps:\n  - skill: plan\n" },
    ]);

    await expect(
      disk.port.createFile({ place, path: ".verdikt/flows/notes.yaml" }),
    ).resolves.toBe(true);
    await expect(
      disk.port.createFile({ place, path: ".verdikt/flows/ship.yaml" }),
    ).resolves.toBe(false);
    await expect(
      disk.port.createFile({
        place: join(disk.root, "home"),
        path: ".verdikt/flows/solo.yaml",
      }),
    ).resolves.toBe(true);

    const flows = await disk.port.files(join(place, ".verdikt/flows"));
    expect(
      flows.map(({ name, definition }) => ({
        name,
        steps: definition?.steps.length,
      })),
    ).toEqual(
      expect.arrayContaining([
        { name: "notes", steps: 0 },
        { name: "ship", steps: 1 },
      ]),
    );
    expect(
      (await disk.port.files(join(disk.root, "home", ".verdikt/flows"))).map(
        ({ name }) => name,
      ),
    ).toEqual(["solo"]);
  });

  it("reads a version 2 flow's next: tables, jumps, answer:, max: and on_fail:, the route placed at its key", async () => {
    const text = [
      "version: 2",
      "steps:",
      "  - skill: implement",
      "  - run: ./review.sh",
      "    id: review",
      "    outputs:",
      "      kind: { type: text }",
      "    answer: ${{ steps.review.outputs.kind }}",
      "    next: { pass: ship, fail: implement }",
      "    max: 3",
      "  - run: ./check.sh",
      "    on_fail: { goto: implement, max: 2 }",
      "  - skill: ship",
      "    next: end",
      "",
    ].join("\n");

    const file = disk.port.parsed({ file: "loop.yaml", text });
    const steps = file?.definition?.steps ?? [];

    expect(file?.problem).toBeNull();
    expect(file?.definition?.version).toBe(2);
    expect(
      steps.map((step) => (step.kind === "unknown" ? null : step.route)),
    ).toEqual([
      null,
      {
        answer: { step: "review", key: "kind" },
        next: {
          kind: "table",
          edges: [
            { answer: "pass", to: { kind: "step", id: "ship" } },
            { answer: "fail", to: { kind: "step", id: "implement" } },
          ],
        },
        max: 3,
        place: expect.objectContaining({ line: 9 }),
      },
      {
        answer: null,
        next: {
          kind: "table",
          edges: [
            { answer: "ok", to: { kind: "below" } },
            { answer: "failed", to: { kind: "step", id: "implement" } },
          ],
        },
        max: 2,
        place: expect.objectContaining({ line: 12 }),
      },
      {
        answer: null,
        next: { kind: "jump", to: { kind: "end" } },
        max: null,
        place: expect.objectContaining({ line: 14 }),
      },
    ]);
  });

  it("reports a next: in a flow without version: 2, at the next: line", () => {
    const file = disk.port.parsed({
      file: "old.yaml",
      text: afterPlan(["  - skill: build", "    next: end"]),
    });

    expect(file?.definition).toBeNull();
    expect(file?.problem).toMatchObject({
      reason:
        "Step 2 has next:, which needs version: 2 at the top of the flow.",
      place: expect.objectContaining({ line: 4 }),
    });
  });

  it("reports a route out of shape: next: with on_fail:, answer: or max: alone, max: beside on_fail:, a bad answer:, an unknown version", () => {
    const reasons = Object.fromEntries(
      Object.entries({
        both: ["    next: end", "    on_fail: { goto: plan }"],
        answer: ["    answer: ${{ steps.plan.outputs.kind }}"],
        max: ["    max: 2"],
        beside: ["    on_fail: { goto: plan }", "    max: 2"],
        written: ["    answer: kind", "    next: { a: end }"],
        empty: ["    next: {}"],
      }).map(([name, lines]) => [
        name,
        disk.port.parsed({
          file: `${name}.yaml`,
          text: ["version: 2", ...afterPlan(lines).split("\n")].join("\n"),
        })?.problem?.reason,
      ]),
    );

    expect(reasons).toEqual({
      both: expect.stringContaining("a step has next: or on_fail:, not both"),
      answer: expect.stringContaining("answer: goes with next:"),
      max: expect.stringContaining("max: goes with next:"),
      beside: expect.stringContaining("the max: of on_fail: goes inside it"),
      written: expect.stringContaining(
        "answer: is one ${{ steps.<id>.outputs.<key> }}",
      ),
      empty: expect.stringContaining("a next: table lists at least one answer"),
    });
    expect(
      disk.port.parsed({ file: "v3.yaml", text: "version: 3\nsteps: []\n" })
        ?.problem?.reason,
    ).toContain("version: is 1 or 2");
  });

  it("reads a flow's inputs, one type or several, their defaults as text, and a step's outputs", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [
      {
        name: "ship",
        text: [
          "inputs:",
          "  issue: { type: [url, text], required: true }",
          "  version: { type: number, min: 1, max: 99, default: 3 }",
          "  kind: { type: choice, options: [minor, patch] }",
          "  notes: { type: switch, default: true, secret: true }",
          "  topic: { type: text, suggest: ./scripts/./topics.sh, strict: true }",
          "steps:",
          "  - skill: impl",
          "    args: ${{ inputs.issue }}",
          "    outputs:",
          "      pr_url: { type: url, required: true, refresh: ./scripts/./pr-status.sh }",
          "      notes: { type: text, show: false }",
          "  - run: ./scripts/check.sh",
          "    outputs:",
          "      report: { type: summary, secret: true }",
          "",
        ].join("\n"),
      },
    ]);

    const [file] = await disk.port.files(flows);
    const inputs = file?.definition?.inputs ?? [];
    const steps = file?.definition?.steps ?? [];

    expect(file?.problem).toBeNull();
    expect(
      inputs.map(({ name, types, required, default: value }) => [
        name,
        types,
        required,
        value,
      ]),
    ).toEqual([
      ["issue", ["url", "text"], true, null],
      ["version", ["number"], false, "3"],
      ["kind", ["choice"], false, null],
      ["notes", ["switch"], false, "true"],
      ["topic", ["text"], false, null],
    ]);
    expect(inputs[1]).toMatchObject({ min: 1, max: 99 });
    expect(inputs[2]?.options).toEqual(["minor", "patch"]);
    expect(inputs[3]?.secret).toBe(true);
    expect(inputs[4]).toMatchObject({
      suggest: "scripts/topics.sh",
      strict: true,
    });
    expect(
      steps.map((step) => ("outputs" in step ? step.outputs : null)),
    ).toEqual([
      [
        {
          key: "pr_url",
          type: "url",
          required: true,
          secret: false,
          refresh: "scripts/pr-status.sh",
          show: true,
        },
        {
          key: "notes",
          type: "text",
          required: false,
          secret: false,
          refresh: null,
          show: false,
        },
      ],
      [
        {
          key: "report",
          type: "summary",
          required: false,
          secret: true,
          refresh: null,
          show: true,
        },
      ],
    ]);
  });

  it("reads a flow without inputs: with no input, and a step without outputs: with no declaration", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [{ name: "plain", text: afterPlan([]) }]);

    const [file] = await disk.port.files(flows);

    expect(file?.definition?.inputs).toEqual([]);
    expect(file?.definition?.steps[0]).toMatchObject({ outputs: null });
  });

  it("reports an input or an output out of shape, and a ${{ }} on a run: line, with where", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [
      {
        name: "type",
        text: [
          "inputs:",
          "  goal: { type: colour }",
          ...afterPlan([]).split("\n"),
        ].join("\n"),
      },
      {
        name: "choice",
        text: [
          "inputs:",
          "  kind: { type: choice }",
          ...afterPlan([]).split("\n"),
        ].join("\n"),
      },
      {
        name: "mixed",
        text: [
          "inputs:",
          "  skill: { type: [skill, text] }",
          ...afterPlan([]).split("\n"),
        ].join("\n"),
      },
      {
        name: "hidden",
        text: [
          "inputs:",
          "  skill: { type: skill, secret: true }",
          ...afterPlan([]).split("\n"),
        ].join("\n"),
      },
      {
        name: "reserved",
        text: [
          "inputs:",
          "  arguments: { type: text }",
          ...afterPlan([]).split("\n"),
        ].join("\n"),
      },
      {
        name: "key",
        text: [
          "inputs:",
          "  goal: { type: text, requird: true }",
          ...afterPlan([]).split("\n"),
        ].join("\n"),
      },
      {
        name: "output",
        text: afterPlan([
          "  - run: ./check.sh",
          "    outputs:",
          "      pr: { type: link }",
        ]),
      },
      {
        name: "shell",
        text: afterPlan(["  - run: ./check.sh ${{ inputs.goal }}"]),
      },
      {
        name: "refresh",
        text: afterPlan([
          "  - run: ./check.sh",
          "    outputs:",
          "      pr: { type: url, refresh: ../status.sh }",
        ]),
      },
      {
        name: "secret",
        text: afterPlan([
          "  - run: ./check.sh",
          "    outputs:",
          "      pr: { type: url, secret: true, refresh: ./status.sh }",
        ]),
      },
    ]);

    const files = await disk.port.files(flows);

    expect(
      Object.fromEntries(
        files.map(({ name, problem }) => [name, problem?.reason]),
      ),
    ).toEqual({
      type: expect.stringMatching(
        /^The flow is not valid at inputs\.goal\.type: /u,
      ),
      choice:
        "The flow is not valid at inputs.kind.options: a choice input lists its options:.",
      mixed:
        "The flow is not valid at inputs.skill.type: a skill input takes no other type.",
      hidden:
        "The flow is not valid at inputs.skill.secret: a skill input is not secret: the run shows the skill it runs.",
      reserved:
        "The flow is not valid at inputs.arguments: arguments is the text after /name, not an input.",
      key: "Unknown key `requird`. Did you mean `required`?",
      output: expect.stringMatching(
        /^The flow is not valid at steps\.1\.outputs\.pr\.type: /u,
      ),
      shell:
        "The flow is not valid at steps.1.run: a run: line takes no ${{ }}: a script reads its inputs on stdin.",
      refresh: expect.stringMatching(
        /^The flow is not valid at steps\.1\.outputs\.pr\.refresh: /u,
      ),
      secret:
        "The flow is not valid at steps.1.outputs.pr.refresh: a secret output is never shown, so it has nothing to refresh.",
    });
  });

  it("reads an ask: step, its question, its fields text by default, and the next: table whose answers are its buttons", () => {
    const text = [
      "version: 2",
      "steps:",
      "  - skill: review",
      "  - ask: Review still asks for rework after ${{ loop.round }} rounds. Open the PR?",
      "    id: decide",
      "    fields:",
      "      note: { label: Note for open-pr }",
      "      size: { type: choice, options: [small, large], required: true }",
      "    next: { Open as draft: open-pr, End the run: end }",
      "  - run: ./open-pr.sh",
      "    id: open-pr",
      "    confirm: true",
      "",
    ].join("\n");

    const file = disk.port.parsed({ file: "ship.yaml", text });
    const steps = file?.definition?.steps ?? [];

    expect(file?.problem).toBeNull();
    expect(steps[1]).toEqual({
      kind: "ask",
      notify: null,
      id: "decide",
      question:
        "Review still asks for rework after ${{ loop.round }} rounds. Open the PR?",
      fields: [
        {
          name: "note",
          type: "text",
          label: "Note for open-pr",
          required: false,
          options: [],
        },
        {
          name: "size",
          type: "choice",
          label: null,
          required: true,
          options: ["small", "large"],
        },
      ],
      place: expect.objectContaining({ line: 4 }),
      route: {
        answer: null,
        next: {
          kind: "table",
          edges: [
            { answer: "Open as draft", to: { kind: "step", id: "open-pr" } },
            { answer: "End the run", to: { kind: "end" } },
          ],
        },
        max: null,
        place: expect.objectContaining({ line: 9 }),
      },
    });
    expect(steps.map((step) => "confirm" in step && step.confirm)).toEqual([
      false,
      false,
      true,
    ]);
  });

  it("reports an ask: step out of shape: an empty question, beside skill:, a choice with no options, a field named outcome, a key of another kind, a confirm: with foreach:", () => {
    const reasons = Object.fromEntries(
      Object.entries({
        empty: ["  - ask: ''"],
        beside: ["  - ask: Go on?", "    skill: build"],
        choice: ["  - ask: Go on?", "    fields: { size: { type: choice } }"],
        outcome: ["  - ask: Go on?", "    fields: { outcome: {} }"],
        other: ["  - ask: Go on?", "    then: waits"],
        unknown: ["  - ask: Go on?", "    timeoutt: 2m"],
        foreach: [
          "  - skill: build",
          "    foreach: ${{ inputs.goal }}",
          "    confirm: true",
        ],
      }).map(([name, lines]) => [
        name,
        disk.port.parsed({
          file: `${name}.yaml`,
          text: ["steps:", "  - skill: plan", ...lines, ""].join("\n"),
        })?.problem?.reason,
      ]),
    );

    expect(reasons).toEqual({
      empty: expect.stringContaining("an ask: question is not empty"),
      beside: expect.stringContaining(
        "a step is one of skill:, run:, tool:, ask:, choose:, merge:, flow: or workflow:",
      ),
      choice: expect.stringContaining("a choice field lists its options:"),
      outcome: expect.stringContaining(
        "outcome is the button the answer picks, not a field",
      ),
      other: expect.stringContaining(
        "an ask: step takes only id:, fields:, notify:, next: and max:",
      ),
      unknown: expect.stringContaining("Unknown key `timeoutt`."),
      foreach: expect.stringContaining(
        "confirm: asks once before the step runs, so the step has no foreach:",
      ),
    });
  });

  it("reads a flow: step, its name with or without /, the argument after it, its foreach: and its route", () => {
    const text = [
      "version: 2",
      "steps:",
      "  - skill: plan",
      "  - flow: /final ship it now",
      "    id: wrap-up",
      "    next: end",
      "  - flow: acme:compare",
      "    foreach: ${{ inputs.models }}",
      "    max_parallel: 1",
      "",
    ].join("\n");

    const file = disk.port.parsed({ file: "ship.yaml", text });
    const steps = file?.definition?.steps ?? [];

    expect(file?.problem).toBeNull();
    expect(steps.slice(1)).toEqual([
      {
        kind: "flow",
        id: "wrap-up",
        flow: "final",
        argument: "ship it now",
        foreach: null,
        place: expect.objectContaining({ line: 4 }),
        route: {
          answer: null,
          next: { kind: "jump", to: { kind: "end" } },
          max: null,
          place: expect.objectContaining({ line: 6 }),
        },
      },
      {
        kind: "flow",
        id: null,
        flow: "acme:compare",
        argument: null,
        foreach: "${{ inputs.models }}",
        place: expect.objectContaining({ line: 7 }),
        route: null,
      },
    ]);
  });

  it.each([
    ["flow", "/final"],
    ["workflow", "audit"],
  ])(
    "refuses workspace: own on a %s: step at its own line, and says why",
    (kind, name) => {
      const problem = disk.port.parsed({
        file: "ship.yaml",
        text: afterPlan([
          `  - ${kind}: ${name}`,
          "    id: parts",
          "    foreach: api web",
          "    workspace: own",
          "  - merge: all",
        ]),
      })?.problem;

      expect(problem).toMatchObject({
        reason: `The flow is not valid at steps.1.workspace: a ${kind}: step plays its items one after the other in the task's worktree, so it takes no workspace:.`,
        place: { line: 6 },
      });
    },
  );

  it("reads the title: of a flow, its text and the inputs it names, null when it has none", () => {
    const plan = ["steps:", "  - skill: plan", ""];
    const titled = [
      'title: "Ship ${{ inputs.issue }}"',
      "inputs:",
      "  issue: { type: text }",
      ...plan,
    ].join("\n");

    expect(
      disk.port.parsed({ file: "ship.yaml", text: titled })?.definition?.title,
    ).toBe("Ship ${{ inputs.issue }}");
    expect(
      disk.port.parsed({ file: "ship.yaml", text: plan.join("\n") })?.definition
        ?.title,
    ).toBeNull();
  });

  it.each([
    [
      "${{ inputs.isue }}",
      'The title: reads ${{ inputs.isue }}, but the flow has no input "isue".',
    ],
    [
      "${{ inputs.token }}",
      "The title: reads ${{ inputs.token }}, but token is secret and a task's title is shown.",
    ],
    [
      "${{ steps.plan.outputs.name }}",
      "The title: reads ${{ steps.plan.outputs.name }}, but it takes only ${{ inputs.<name> }}: the task is titled before any step runs.",
    ],
    [
      "${{ inputs.issue.type }}",
      "The title: reads ${{ inputs.issue.type }}, but it takes only ${{ inputs.<name> }}: the task is titled before any step runs.",
    ],
    [
      "${{ toJSON('}') }}",
      "The title: reads ${{ toJSON('}') }}, but it takes only ${{ inputs.<name> }}: the task is titled before any step runs.",
    ],
    [
      "$ARGUMENTS",
      "The title: reads $ARGUMENTS, but it takes only ${{ inputs.<name> }}: the task is titled before any step runs.",
    ],
  ])("refuses a title: that reads %s, at its line", (reference, reason) => {
    expect(
      disk.port.parsed({
        file: "ship.yaml",
        text: [
          "description: Ship an issue.",
          `title: Ship ${reference}`,
          "inputs:",
          "  issue: { type: text }",
          "  token: { type: text, secret: true }",
          "steps:",
          "  - skill: plan",
          "",
        ].join("\n"),
      })?.problem,
    ).toMatchObject({ reason, place: { line: 2 } });
  });

  it("reads the labels: of a flow, a text, one input, one step output or a key alone", () => {
    const flow = disk.port.parsed({
      file: "report.yaml",
      text: [
        "inputs:",
        "  client: { type: text }",
        "labels:",
        "  Client: ${{ inputs.client }}",
        "  owner: ${{ steps.identify.outputs.owner }}",
        "  project: reports",
        "  urgent:",
        "steps:",
        "  - skill: identify",
        "",
      ].join("\n"),
    });

    expect(flow?.definition?.labels).toEqual([
      {
        key: "client",
        value: { kind: "input", name: "client" },
        place: expect.anything(),
      },
      {
        key: "owner",
        value: { kind: "output", step: "identify", key: "owner" },
        place: expect.anything(),
      },
      {
        key: "project",
        value: { kind: "text", text: "reports" },
        place: expect.anything(),
      },
      {
        key: "urgent",
        value: { kind: "text", text: null },
        place: expect.anything(),
      },
    ]);
  });

  it.each([
    [
      "client: ${{ inputs.clent }}",
      'The label client reads ${{ inputs.clent }}, but the flow has no input "clent".',
    ],
    [
      "client: ${{ inputs.token }}",
      "The label client reads ${{ inputs.token }}, but token is secret and a label is shown.",
    ],
    [
      "client: for ${{ inputs.client }}",
      "The label client reads for ${{ inputs.client }}, but a label takes a text, one ${{ inputs.<name> }} or one ${{ steps.<id>.outputs.<key> }}.",
    ],
    [
      "9lives: yes",
      "The label 9lives is not valid. A key starts with a letter.",
    ],
  ])("refuses the label %s, at its line", (label, reason) => {
    expect(
      disk.port.parsed({
        file: "report.yaml",
        text: [
          "inputs:",
          "  client: { type: text }",
          "  token: { type: text, secret: true }",
          "labels:",
          `  ${label}`,
          "steps:",
          "  - skill: plan",
          "",
        ].join("\n"),
      })?.problem,
    ).toMatchObject({ reason, place: { line: 5 } });
  });

  it("refuses labels: in a step, and says where they go", () => {
    expect(
      disk.port.parsed({
        file: "report.yaml",
        text: "steps:\n  - skill: plan\n    labels:\n      client: acme\n",
      })?.problem,
    ).toMatchObject({
      reason: expect.stringContaining("at the top level of the flow") as string,
      place: { line: 3 },
    });
  });

  it("reports a flow: step out of shape: an empty name, a key of another kind, beside skill:, a max_parallel: other than 1, an unknown key", () => {
    const reasons = Object.fromEntries(
      Object.entries({
        empty: ["  - flow: /"],
        agent: ["  - flow: /final", "    agent: codex"],
        outputs: ["  - flow: /final", "    outputs: [url]"],
        beside: ["  - flow: /final", "    skill: build"],
        run: ["  - run: ./build.sh", "    flow: /final"],
        parallel: [
          "  - flow: /final",
          "    foreach: ${{ inputs.goal }}",
          "    max_parallel: 2",
        ],
        unknown: ["  - flow: /final", "    foreahc: x"],
      }).map(([name, lines]) => [
        name,
        disk.port.parsed({ file: `${name}.yaml`, text: afterPlan(lines) })
          ?.problem?.reason,
      ]),
    );

    expect(reasons).toEqual({
      empty: expect.stringContaining("a flow: step names a flow, as /<name>"),
      agent: expect.stringContaining(
        "a flow: step takes only id:, foreach:, max_parallel:, next:, max:, on_fail: and answer:",
      ),
      outputs: expect.stringContaining(
        "a flow: step takes only id:, foreach:, max_parallel:, next:, max:, on_fail: and answer:",
      ),
      beside: expect.stringContaining(
        "a step is one of skill:, run:, tool:, ask:, choose:, merge:, flow: or workflow:",
      ),
      run: expect.stringContaining(
        "a step is one of skill:, run:, tool:, ask:, choose:, merge:, flow: or workflow:",
      ),
      parallel: expect.stringContaining(
        "max_parallel: is 1: the items of a foreach: step run one after the other",
      ),
      unknown: expect.stringContaining("Unknown key `foreahc`."),
    });
  });

  it("reads a workflow: step, its args, agent, model, effort, foreach and route", () => {
    const text = [
      "version: 2",
      "steps:",
      "  - skill: plan",
      "  - workflow: ship-deep",
      "    id: deep",
      "    args: ${{ steps.plan.outputs.goal }}",
      "    agent: claude",
      "    model: opus",
      "    effort: high",
      "    next: end",
      "  - workflow: review",
      "    foreach: ${{ inputs.models }}",
      "    max_parallel: 1",
      "",
    ].join("\n");

    const file = disk.port.parsed({ file: "ship.yaml", text });
    const steps = file?.definition?.steps ?? [];

    expect(file?.problem).toBeNull();
    expect(steps.slice(1)).toEqual([
      {
        kind: "workflow",
        id: "deep",
        workflow: "ship-deep",
        args: "${{ steps.plan.outputs.goal }}",
        agent: "claude",
        model: "opus",
        effort: "high",
        foreach: null,
        place: expect.objectContaining({ line: 4 }),
        route: {
          answer: null,
          next: { kind: "jump", to: { kind: "end" } },
          max: null,
          place: expect.objectContaining({ line: 10 }),
        },
      },
      {
        kind: "workflow",
        id: null,
        workflow: "review",
        args: null,
        agent: null,
        model: null,
        effort: null,
        foreach: "${{ inputs.models }}",
        place: expect.objectContaining({ line: 11 }),
        route: null,
      },
    ]);
  });

  it("reports a workflow: step out of shape: an empty name, a refused key, beside another kind, an unknown key", () => {
    const reasons = Object.fromEntries(
      Object.entries({
        empty: ["  - workflow: ' '"],
        session: ["  - workflow: ship-deep", "    session: continue"],
        mcp: ["  - workflow: ship-deep", "    mcp: [github]"],
        outputs: ["  - workflow: ship-deep", "    outputs: [url]"],
        secrets: ["  - workflow: ship-deep", "    secrets: [TOKEN]"],
        goesOn: ["  - workflow: ship-deep", "    then: goes-on"],
        beside: ["  - workflow: ship-deep", "    skill: build"],
        flow: ["  - flow: /final", "    workflow: ship-deep"],
        budget: ["  - workflow: ship-deep", "    budget: 10"],
      }).map(([name, lines]) => [
        name,
        disk.port.parsed({ file: `${name}.yaml`, text: afterPlan(lines) })
          ?.problem?.reason,
      ]),
    );

    expect(reasons).toEqual({
      empty: expect.stringContaining(
        "a workflow: step names a workflow of the flows folder",
      ),
      session: expect.stringContaining(
        "a workflow: step starts a new conversation and takes no session:",
      ),
      mcp: expect.stringContaining(
        "a workflow: step gives its agents no MCP server and takes no mcp:",
      ),
      outputs: expect.stringContaining(
        "a workflow: step returns its result as the output result and takes no outputs:",
      ),
      secrets: expect.stringContaining(
        "a workflow: step runs an agent and takes no secrets:",
      ),
      goesOn: expect.stringContaining(
        "a workflow: step goes on by itself and has no then:",
      ),
      beside: expect.stringContaining(
        "a step is one of skill:, run:, tool:, ask:, choose:, merge:, flow: or workflow:",
      ),
      flow: expect.stringContaining(
        "a step is one of skill:, run:, tool:, ask:, choose:, merge:, flow: or workflow:",
      ),
      budget: expect.stringContaining("Unknown key `budget`."),
    });
  });

  it("reads a flow without a flow: step as it did before flow: steps", () => {
    const file = disk.port.parsed({
      file: "ship.yaml",
      text: afterPlan(["  - run: ./build.sh"]),
    });

    expect(file?.problem).toBeNull();
    expect(file?.definition?.steps.map(({ kind }) => kind)).toEqual([
      "skill",
      "script",
    ]);
  });
});

describe("FsFlowDiskAdapter on a real disk", () => {
  let root: string;
  let logger: FakeLoggerAdapter;
  let port: FsFlowDiskAdapter;

  beforeEach(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), "verdikt-flows-")));
    logger = new FakeLoggerAdapter();
    port = new FsFlowDiskAdapter(logger);
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("reads only the .yaml and .yml files of the folder", async () => {
    await mkdir(root, { recursive: true });
    await writeFile(join(root, "notes.md"), "Not a flow.\n");
    await writeFile(join(root, "review.yml"), "steps: []\n");
    await writeFile(join(root, "ship.yaml"), "steps: []\n");

    const files = await port.files(root);

    expect(files.map((file) => file.file).toSorted()).toEqual([
      "review.yml",
      "ship.yaml",
    ]);
    expect(logger.entries).toEqual([]);
  });

  it("refuses a script reached through a linked folder of the source", async () => {
    const place = join(root, "repo");
    await mkdir(join(root, "elsewhere"), { recursive: true });
    await mkdir(place, { recursive: true });
    await writeFile(join(root, "elsewhere", "check.sh"), "echo away\n");
    await symlink(join(root, "elsewhere"), join(place, "scripts"));

    await expect(
      port.scriptAt({ place, path: "scripts/check.sh" }),
    ).resolves.toEqual({ kind: "link" });
    await expect(
      port.readScript({ place, path: "scripts/check.sh" }),
    ).resolves.toEqual({ kind: "link" });
  });

  it("tells a script it may not read from a folder, and a name too long for a file from both", async () => {
    await mkdir(join(root, "tools"));
    await writeFile(join(root, "locked.js"), "one");
    await chmod(join(root, "locked.js"), 0o100);

    await expect(
      port.readScript({ place: root, path: "locked.js" }),
    ).resolves.toEqual({ kind: "unreadable" });
    await expect(
      port.readScript({ place: root, path: "tools" }),
    ).resolves.toEqual({ kind: "other" });
    await expect(
      port.readScript({ place: root, path: "a".repeat(300) }),
    ).resolves.toEqual({ kind: "missing" });
  });

  it("skips a .yaml it cannot read, and says so", async () => {
    await mkdir(join(root, "odd.yaml"));
    await writeFile(join(root, "ship.yaml"), "steps: []\n");

    const files = await port.files(root);

    expect(files.map((file) => file.name)).toEqual(["ship"]);
    expect(logger.entries).toEqual([
      expect.objectContaining({
        level: "warn",
        message: "flow file unreadable",
      }),
    ]);
  });
});
