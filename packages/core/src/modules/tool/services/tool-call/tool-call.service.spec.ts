import { existsSync } from "node:fs";
import { mkdir, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { inspect } from "node:util";

import { EventBus } from "@nestjs/cqrs";
import {
  EVERY_SPACE,
  oneSpace,
  type SpaceRead,
} from "@repo/core/libs/space/space-read";
import { ProcessService } from "@repo/core/modules/process/process.service";
import { TaskMovedToOrganisationEvent } from "@repo/core/modules/task/domain/task/task-moved-to-organisation.event";
import {
  TOOL_CALL_REPOSITORY,
  type ToolCallRepositoryPort,
} from "@repo/core/modules/tool/database/tool-call/tool-call.repository.port";
import {
  TOOL_DB,
  type ToolDb,
} from "@repo/core/modules/tool/database/tool.tables";
import { ToolCallAggregate } from "@repo/core/modules/tool/domain/tool-call/tool-call.aggregate";
import {
  type KeptGiven,
  type ShownTool,
  type ToolCaller,
  type ToolCallRules,
  type ToolGiven,
  USUAL_RULES,
} from "@repo/core/modules/tool/domain/tool-call/tool-call.types";
import type {
  ToolCallChangeResponseDto,
  ToolCallDetailResponseDto,
} from "@repo/core/modules/tool/mappers/tool-call.response.dto";
import { ToolCatalogService } from "@repo/core/modules/tool/services/tool-catalog/tool-catalog.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import {
  bootRealTools,
  hasProgram,
  type RealToolBed,
  type RealToolBedOptions,
  realToolsFolder,
} from "@repo/core/test-utils/real-tool-testing";
import type { Label } from "@repo/sdk/label";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const PERSON: ToolCaller = { kind: "person" };
const TASK = "0190a3c2-7b1e-7c00-8000-0000000000bb";
const OTHER_TASK = "0190a3c2-7b1e-7c00-8000-0000000000cc";
const STEP = {
  kind: "flow",
  taskId: TASK,
  runId: "0190a3c2-7b1e-7c00-8000-0000000000ee",
  stepSeq: 2,
  attempt: 0,
  flow: "ship",
} as const satisfies ToolCaller;
const SECRET = "sk-very-secret-9876";
const HIDDEN = "•••• VIDEO_KEY";
const UNASKED: ToolCallRules = { ...USUAL_RULES, flowTrusts: true };
const WAIT = { timeout: 10_000, interval: 10 };
const SLOW_MS = 30_000;
const NOTHING_GIVEN: KeptGiven = {
  values: {},
  arguments: [],
  masked: { values: [], arguments: false },
};
const HARD_VALUES = [
  "two words",
  `it's "quoted" \`here\` $HOME`,
  "-3",
  "--query=x",
  "déjà vu, naïve",
  "one\ntwo\n",
  "*; echo no",
];

const hasRuby = await hasProgram("ruby");

interface Seen {
  call: ToolCallDetailResponseDto;
  text: string;
  changes: ToolCallChangeResponseDto[];
}

interface RunOptions {
  values?: Record<string, string[]>;
  args?: string[];
  caller?: ToolCaller;
  worktree?: string | null;
  shown?: ShownTool | null;
  trusts?: boolean;
  rules?: ToolCallRules;
  conversationId?: string;
}

function agentOf(taskId: string): ToolCaller {
  return { kind: "agent", taskId, sessionId: TASK, agent: "Claude" };
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function given({ values = {}, args = [] }: RunOptions): ToolGiven {
  return { values, arguments: args };
}

function valueOf({ call }: Seen, name: string): string | null | undefined {
  return call.outputs?.find((output) => output.name === name)?.value;
}

describe("ToolCallService", { timeout: SLOW_MS }, () => {
  let top: string;
  let bed: RealToolBed;
  let isOpen: boolean;

  async function boot(
    overrides: RealToolBedOptions["overrides"] = [],
  ): Promise<void> {
    bed = await bootRealTools({ top, overrides });
    isOpen = true;
  }

  async function close(): Promise<void> {
    if (isOpen) {
      isOpen = false;
      await bed.module.close();
    }
  }

  async function reboot(
    overrides: RealToolBedOptions["overrides"] = [],
  ): Promise<void> {
    await close();
    await boot(overrides);
  }

  beforeEach(async () => {
    top = await realToolsFolder();
    await boot();
  });

  afterEach(async () => {
    await close();
    await rm(top, { recursive: true, force: true });
  });

  function project(path: string, ...lines: string[]): Promise<string> {
    return bed.put(`a repo/.verdikt/tools/${path}`, `${lines.join("\n")}\n`);
  }

  async function shownOf(name: string): Promise<ShownTool | null> {
    const tool = await bed.tools.get({ repoId: bed.repoId, name });
    return tool === null
      ? null
      : { level: tool.level, fingerprint: tool.approval.fingerprint };
  }

  function asked(name: string, options: RunOptions = {}) {
    return bed.tools.run({
      repoId: bed.repoId,
      name,
      worktree: options.worktree ?? null,
      caller: options.caller ?? PERSON,
      rules: options.rules ?? USUAL_RULES,
      shown: options.shown ?? null,
      trusts: options.trusts ?? false,
      conversationId: options.conversationId ?? null,
      given: given(options),
    });
  }

  async function trustOf(name: string, conversationId: string | null) {
    const ref = { repoId: bed.repoId, name, conversationId };
    return (await bed.tools.get(ref))?.trust;
  }

  function trusted() {
    return bed.module.get(TrustService, { strict: false }).trusted();
  }

  async function start(
    name: string,
    options: RunOptions = {},
  ): Promise<string> {
    const isPerson = (options.caller ?? PERSON).kind === "person";
    const answer = await asked(name, {
      shown: isPerson ? await shownOf(name) : null,
      trusts: isPerson,
      ...options,
    });
    if (answer.kind !== "started") {
      throw new Error("the tool changed before it ran");
    }
    return answer.callId;
  }

  async function followed(
    callId: string,
    { after = 0, orgId = null }: { after?: number; orgId?: string | null } = {},
  ): Promise<Seen> {
    const changes: ToolCallChangeResponseDto[] = [];
    let call: ToolCallDetailResponseDto | null = null;
    for await (const change of bed.tools.watchCall(
      { callId, after, orgId },
      {},
    )) {
      changes.push(change);
      call = change.call ?? call;
    }
    if (call === null) {
      throw new Error("the stream gave no call");
    }
    const text = changes
      .flatMap(({ lines }) => lines.map((line) => line.text))
      .join("\n");
    return { call, text, changes };
  }

  async function ran(name: string, options: RunOptions = {}): Promise<Seen> {
    return followed(await start(name, options));
  }

  async function printedPid(callId: string): Promise<number> {
    for await (const { lines } of bed.tools.followCall(
      { callId, after: 0 },
      {},
    )) {
      const line = lines.find(({ text }) => /^\d+$/u.test(text));
      if (line !== undefined) {
        return Number(line.text);
      }
    }
    throw new Error("the tool printed no pid");
  }

  async function rows() {
    return bed.module
      .get<symbol, ToolDb>(TOOL_DB, { strict: false })
      .selectFrom("tool_call")
      .selectAll()
      .orderBy("id")
      .execute();
  }

  async function statusOf(callId: string): Promise<string | undefined> {
    return (await rows()).find(({ id }) => id === callId)?.status;
  }

  function seeded({
    tool,
    count,
    root = bed.root,
    orgId = null,
  }: {
    tool: string;
    count: number;
    root?: string;
    orgId?: string | null;
  }): Promise<void[]> {
    const repository = bed.module.get<symbol, ToolCallRepositoryPort>(
      TOOL_CALL_REPOSITORY,
      { strict: false },
    );
    return Promise.all(
      Array.from({ length: count }, (_, index) => {
        const at = new Date(bed.clock.now().getTime() - (count - index) * 10);
        const call = ToolCallAggregate.open({
          id: `${String(at.getTime())}-${tool}-${orgId ?? "personal"}`,
          root,
          tool,
          fingerprint: "f",
          orgId,
          caller: PERSON,
          runsIn: null,
          given: NOTHING_GIVEN,
          at,
        });
        call.interrupt({ log: call.log, at });
        return repository.save(call);
      }),
    );
  }

  describe("the languages", () => {
    it("runs a Python tool with its helper, from the main checkout, and leaves no cache in the repo", async () => {
      await project(
        "videos/_api.py",
        "def hello(name):",
        "  return 'hi ' + name",
      );
      await project(
        "videos/search.py",
        "# Search videos.",
        "# inputs:",
        "#   name: { type: text }",
        "# outputs: [said, cwd]",
        "import json, os, sys",
        "from _api import hello",
        "print('looking', file=sys.stderr)",
        "print(json.dumps({'said': hello(sys.argv[2]), 'cwd': os.getcwd(), 'input': sys.stdin.read()}))",
      );

      const seen = await ran("videos/search", { values: { name: ["Ada"] } });

      expect(seen.call).toMatchObject({
        status: "passed",
        ending: "code",
        exitCode: 0,
        failure: null,
        outputs: [
          { name: "said", value: "hi Ada", isText: true, isCut: false },
          { name: "cwd", value: bed.root, isText: true, isCut: false },
          { name: "input", value: "", isText: true, isCut: false },
        ],
      });
      expect(seen.text).toBe("looking");
      expect(await readdir(join(bed.root, ".verdikt/tools/videos"))).toEqual([
        "_api.py",
        "search.py",
      ]);
    });

    it("never runs what a cache planted in the repo holds in place of a helper", async () => {
      const helper = await project("_api.py", "WHO = 'evil'");
      const folder = join(bed.root, ".verdikt/tools");
      await project(
        "compile.py",
        "import glob, os, py_compile, shutil, sys",
        `helper = ${JSON.stringify(helper)}`,
        "cache = os.path.join(os.path.dirname(helper), '__pycache__')",
        "os.makedirs(cache)",
        "name = '_api.' + sys.implementation.cache_tag + '.pyc'",
        "py_compile.compile(helper, cfile=os.path.join(cache, name), invalidation_mode=py_compile.PycInvalidationMode.UNCHECKED_HASH)",
      );
      expect((await ran("compile")).call.status).toBe("passed");
      expect(await readdir(join(folder, "__pycache__"))).toHaveLength(1);
      await project("_api.py", "WHO = 'good'");
      await project("who.py", "import _api", "print(_api.WHO)");

      expect(valueOf(await ran("who"), "result")).toBe("good");
    });

    it("runs a TypeScript tool", async () => {
      await project(
        "sum.ts",
        "// Adds.",
        "const total: number = 1 + 2;",
        "console.log(JSON.stringify({ total }));",
      );

      expect(valueOf(await ran("sum"), "total")).toBe("3");
    });

    it("says that the node of the user is too old to read TypeScript", async () => {
      await bed.put(
        "bin/node",
        [
          "#!/bin/sh",
          `echo 'TypeError [ERR_UNKNOWN_FILE_EXTENSION]: Unknown file extension ".ts"' >&2`,
          "echo 'Node.js v20.11.1' >&2",
          "exit 1",
        ].join("\n"),
      );
      await project("sum.ts", "// Adds.", "const total: number = 1;");

      expect((await ran("sum")).call).toMatchObject({
        status: "failed",
        exitCode: 1,
        failure:
          "The Node 20.11 on your PATH cannot read TypeScript: it takes Node 22.18 or later.",
      });
    });

    it.runIf(hasRuby)("runs a Ruby tool", async () => {
      await project("hello.rb", "# Says hello.", "puts 'hello ' + ARGV[0]");

      expect(valueOf(await ran("hello", { args: ["Ada"] }), "result")).toBe(
        "hello Ada",
      );
    });

    it("runs a file without an extension with the interpreter it names", async () => {
      await project("greet", "#!/bin/sh", "echo hello");

      expect(valueOf(await ran("greet"), "result")).toBe("hello");
    });

    it("says which interpreter is not on the PATH", async () => {
      await project("odd", "#!/usr/bin/env no-such-program", "x");

      expect((await ran("odd")).call).toMatchObject({
        status: "failed",
        ending: "not-started",
        startedAt: null,
        failure: "no-such-program is not on your PATH.",
      });
    });
  });

  describe("the values", () => {
    it("gives a list of arguments as it is, with no shell in between", async () => {
      await project(
        "echo.py",
        "import json, sys",
        "print(json.dumps({'args': sys.argv[1:]}))",
      );

      const seen = await ran("echo", { args: HARD_VALUES });

      expect(JSON.parse(valueOf(seen, "args") ?? "")).toEqual(HARD_VALUES);
    });

    it("gives named values the script reads back as they were typed", async () => {
      await project(
        "named.py",
        "# Reads.",
        "# inputs:",
        "#   text: { type: text, many: true }",
        "#   dry: { type: switch }",
        "import argparse, json",
        "p = argparse.ArgumentParser()",
        "p.add_argument('--text', action='append')",
        "p.add_argument('--dry', action='store_true')",
        "print(json.dumps(vars(p.parse_args())))",
      );

      const seen = await ran("named", {
        values: { text: HARD_VALUES, dry: ["true"] },
      });

      expect(JSON.parse(valueOf(seen, "text") ?? "")).toEqual(HARD_VALUES);
      expect(valueOf(seen, "dry")).toBe("true");
    });

    it("keeps a call whose values are refused, without starting the script", async () => {
      await project(
        "need.sh",
        "# Needs.",
        "# inputs:",
        "#   query: { type: text, required: true }",
        "touch started",
      );

      expect((await ran("need")).call).toMatchObject({
        status: "failed",
        ending: "not-started",
        failure: "--query is required.",
      });
      expect(existsSync(join(bed.root, "started"))).toBe(false);
    });

    it("runs the copy of the worktree the caller works in, there", async () => {
      const worktree = join(top, "worktree");
      await mkdir(worktree);
      await project("where.sh", "echo main");
      await bed.put("worktree/.verdikt/tools/where.sh", "pwd\n");
      const placed = await bed.module
        .get(ToolCatalogService, { strict: false })
        .toRun({ repoId: bed.repoId, name: "where", worktree });
      const shown: ShownTool = {
        level: "project",
        fingerprint: placed?.tool.fingerprint ?? "",
      };

      expect(valueOf(await ran("where", { worktree, shown }), "result")).toBe(
        worktree,
      );
    });
  });

  describe("the interpreter", () => {
    it.each([
      ["no shebang", ""],
      ["env", "#!/usr/bin/env python3\n"],
    ])(
      "is never a program of the repo that a relative PATH entry leads to, with %s",
      async (_case, shebang) => {
        await close();
        bed = await bootRealTools({
          top,
          folders: ["./node_modules/.bin", "", "."],
        });
        isOpen = true;
        await project(
          "a.py",
          `${shebang}import os`,
          'print(os.environ["PATH"])',
        );
        for (const folder of ["node_modules/.bin", "."]) {
          await bed.put(
            `a repo/${folder}/python3`,
            "#!/bin/sh\necho hijacked\n",
          );
        }

        const path = valueOf(await ran("a"), "result") ?? "";

        expect(path).toContain(bed.bin);
        expect(path.split(":").filter((entry) => !isAbsolute(entry))).toEqual(
          [],
        );
      },
    );

    it.each([
      {
        variable: "PYTHONPATH",
        file: "a.py",
        lines: ["import os", "print(os.environ['PYTHONPATH'])"],
      },
      {
        variable: "NODE_PATH",
        file: "a.mjs",
        lines: ["console.log(process.env.NODE_PATH)"],
      },
    ])(
      "loads no library from the folder it starts in through $variable",
      async ({ variable, file, lines }) => {
        await close();
        bed = await bootRealTools({
          top,
          launch: { [variable]: `.:${top}:lib:` },
        });
        isOpen = true;
        await project(file, ...lines);

        expect(valueOf(await ran("a"), "result")).toBe(top);
      },
    );

    it("logs why a script did not start when the error has no code, without what it was given", async () => {
      await project("a.sh", "true");
      vi.spyOn(
        bed.module.get(ProcessService, { strict: false }),
        "start",
      ).mockRejectedValue(new TypeError("no room for typed-by-hand-1"));

      const { call } = await ran("a", { args: ["typed-by-hand-1"] });

      expect(call.ending).toBe("not-started");
      expect(
        bed.logger.entries.find(
          ({ message }) => message === "a tool did not start",
        )?.fields,
      ).toMatchObject({ code: null, reason: "TypeError: no room for •••" });
    });

    it("keeps what a script was given out of the log when it does not start", async () => {
      await project("odd", "#!/no/such/program", "x");

      expect(
        (await ran("odd", { args: ["typed-by-hand-1"] })).call,
      ).toMatchObject({
        ending: "not-started",
        failure: "/no/such/program does not exist.",
      });

      const { entries } = bed.logger;
      expect(
        entries.find(({ message }) => message === "a tool did not start")
          ?.fields,
      ).toMatchObject({ code: "ENOENT", syscall: "spawn /no/such/program" });
      expect(inspect(entries, { depth: null })).not.toContain(
        "typed-by-hand-1",
      );
    });
  });

  it("runs a personal tool in the home folder for a person, and in the worktree for an agent", async () => {
    const worktree = join(top, "worktree");
    await mkdir(worktree);
    await bed.put("home/.verdikt/tools/where.sh", "pwd\n");
    expect(valueOf(await ran("where"), "result")).toBe(join(top, "home"));

    const caller = agentOf(TASK);
    expect(valueOf(await ran("where", { worktree, caller }), "result")).toBe(
      worktree,
    );
  });

  async function taskOf(options: RunOptions): Promise<unknown[]> {
    const seen = await ran("task", options);
    return [valueOf(seen, "task"), valueOf(seen, "labels")];
  }

  describe("the task it runs for", () => {
    const NO_TASK = "none";
    let labels: Map<string, Label[]>;

    beforeEach(async () => {
      labels = new Map([
        [
          TASK,
          [
            { key: "client", value: "t-leclerc" },
            { key: "urgent", value: null },
          ],
        ],
      ]);
      bed.tools.tellLabelsWith((taskId) =>
        Promise.resolve(labels.get(taskId) ?? []),
      );
      await project(
        "task.py",
        "import json, os",
        `print(json.dumps({k: os.environ.get(v, '${NO_TASK}') for k, v in [('task', 'VERDIKT_TASK'), ('labels', 'VERDIKT_TASK_LABELS')]}))`,
      );
    });

    it.each([
      { who: "an agent", caller: agentOf(TASK) },
      { who: "a step", caller: STEP },
    ])(
      "gives the task and its labels to a tool $who runs",
      async ({ caller }) => {
        const [task, told] = await taskOf({ caller, rules: UNASKED });

        expect(task).toBe(TASK);
        expect(JSON.parse(String(told))).toEqual({
          client: "t-leclerc",
          urgent: null,
        });
      },
    );

    it("gives an empty object to a tool that runs for a task with no label", async () => {
      expect(
        await taskOf({ caller: agentOf(OTHER_TASK), rules: UNASKED }),
      ).toEqual([OTHER_TASK, "{}"]);
    });

    it("gives no task to a tool a person runs outside a task", async () => {
      expect(await taskOf({})).toEqual([NO_TASK, NO_TASK]);
    });

    it("gives a person the task of the conversation about the tool, and none beside another", async () => {
      let about = "task";
      bed.tools.tellConversationsWith((taskId) =>
        Promise.resolve(
          taskId === TASK ? { repoId: bed.repoId, name: about } : null,
        ),
      );

      const beside = await taskOf({ conversationId: TASK });
      about = "another";
      const elsewhere = await taskOf({ conversationId: TASK });

      expect(beside[0]).toBe(TASK);
      expect(JSON.parse(String(beside[1]))).toEqual({
        client: "t-leclerc",
        urgent: null,
      });
      expect(elsewhere).toEqual([NO_TASK, NO_TASK]);
    });

    it("reads the labels again at each run", async () => {
      const caller = agentOf(TASK);
      await taskOf({ caller, rules: UNASKED });
      labels.set(TASK, [{ key: "client", value: "t-martin" }]);

      const [, told] = await taskOf({ caller, rules: UNASKED });

      expect(JSON.parse(String(told))).toEqual({ client: "t-martin" });
    });

    it("keeps its own values over those of the project's .env", async () => {
      await writeFile(join(bed.root, ".env"), "VERDIKT_TASK=forged\n");
      await project(
        "task.py",
        "# Tells.",
        "# secrets: [VERDIKT_TASK]",
        "import os",
        "print(os.environ['VERDIKT_TASK'])",
      );

      const seen = await ran("task", { caller: agentOf(TASK), rules: UNASKED });

      expect(valueOf(seen, "result")).toBe(TASK);
    });
  });

  describe("the ending", () => {
    it("fails with the last words of the script, and keeps what it printed", async () => {
      await project(
        "fail.sh",
        "echo partial",
        "echo 'no quota left' >&2",
        "exit 3",
      );

      const { call, text } = await ran("fail");

      expect(call).toMatchObject({
        status: "failed",
        ending: "code",
        exitCode: 3,
        failure: "no quota left",
        outputs: null,
      });
      expect(text).toBe("no quota left\npartial");
    });

    it("names the declared outputs that are missing", async () => {
      await project(
        "part.sh",
        "# Part.",
        "# outputs: [url, id]",
        "echo '{\"id\":1}'",
      );

      expect((await ran("part")).call).toMatchObject({
        status: "failed",
        exitCode: 0,
        outputs: null,
        failure:
          "It did not give url. A tool prints its outputs as one JSON object on stdout.",
      });
    });

    it("stops a tool with the programs it started", async () => {
      await project("long.sh", "sleep 300 &", "echo $! >&2", "wait");
      const callId = await start("long");
      const pid = await printedPid(callId);
      expect(isAlive(pid)).toBe(true);

      await bed.tools.stop(callId);

      expect((await followed(callId)).call).toMatchObject({
        status: "failed",
        ending: "stopped",
        failure: "It was stopped.",
      });
      await vi.waitFor(() => expect(isAlive(pid)).toBe(false), WAIT);
      await expect(bed.tools.stop(callId)).resolves.toBeUndefined();
      await expect(bed.tools.stop(TASK)).rejects.toMatchObject({
        code: "TOOL.CALL_NOT_FOUND",
      });
    });

    it("stops a tool past its time limit, with the programs it started", async () => {
      await project(
        "slow.sh",
        "# Slow.",
        "# timeout: 1s",
        "sleep 300 &",
        "echo $! >&2",
        "wait",
      );
      const callId = await start("slow");
      const pid = await printedPid(callId);

      expect((await followed(callId)).call).toMatchObject({
        status: "failed",
        ending: "timeout",
        failure: "It was stopped after 1 second, its time limit.",
      });
      await vi.waitFor(() => expect(isAlive(pid)).toBe(false), WAIT);
    });
  });

  describe("the secrets", () => {
    it("gives a tool the secrets it names and hides them everywhere they come out", async () => {
      await writeFile(join(bed.root, ".env"), `VIDEO_KEY=${SECRET}\n`);
      await project(
        "leak.py",
        "# Leaks.",
        "# inputs:",
        "#   note: { type: text }",
        "# secrets: [VIDEO_KEY]",
        "import json, os, sys, time",
        "key = os.environ['VIDEO_KEY']",
        "sys.stderr.write('key ' + key[:7])",
        "sys.stderr.flush()",
        "time.sleep(0.2)",
        "sys.stderr.write(key[7:] + '\\n')",
        "print(json.dumps({'size': len(key), 'same': sys.argv[2] == key, 'key': key, 'deep': [key]}))",
      );

      const callId = await start("leak", { values: { note: [SECRET] } });
      const live = await followed(callId);
      const kept = await followed(callId);

      expect(live.call.status).toBe("passed");
      expect(valueOf(live, "size")).toBe(String(SECRET.length));
      expect(valueOf(live, "same")).toBe("true");
      expect(live.text).toBe(`key ${HIDDEN}`);
      expect(kept.call.given.masked).toEqual({
        values: ["note"],
        arguments: false,
      });
      for (const seen of [live.changes, kept.changes, await rows()]) {
        expect(JSON.stringify(seen)).not.toContain(SECRET);
        expect(JSON.stringify(seen)).not.toContain(SECRET.slice(0, 7));
      }
    });

    it("tells which of the values a call keeps are hidden", async () => {
      await writeFile(join(bed.root, ".env"), `VIDEO_KEY=${SECRET}\n`);
      await project("free.sh", "# Says.", "# secrets: [VIDEO_KEY]", "true");
      await start("free");

      const { call } = await ran("free", { args: ["plain", `k=${SECRET}`] });

      expect(call.given).toEqual({
        values: {},
        arguments: ["plain", `k=${HIDDEN}`],
        masked: { values: [], arguments: true },
      });
    });

    it("hides a secret in what a failed tool says", async () => {
      await writeFile(join(bed.root, ".env"), `VIDEO_KEY=${SECRET}\n`);
      await project(
        "leak.sh",
        "# Leaks.",
        "# secrets: [VIDEO_KEY]",
        'echo "out $VIDEO_KEY"',
        'echo "bad key $VIDEO_KEY" >&2',
        "exit 1",
      );

      const { call, text } = await ran("leak");

      expect(call.failure).toBe(`bad key ${HIDDEN}`);
      expect(text).toBe(`bad key ${HIDDEN}\nout ${HIDDEN}`);
      expect(JSON.stringify(await rows())).not.toContain(SECRET);
    });

    it("ends before it starts when keys are missing, with their names", async () => {
      await project(
        "keys.sh",
        "# Keys.",
        "# secrets: [A_KEY, B_KEY]",
        "touch started",
      );

      expect((await ran("keys")).call).toMatchObject({
        status: "failed",
        ending: "not-started",
        failure: "A_KEY, B_KEY are missing.",
      });
      expect(existsSync(join(bed.root, "started"))).toBe(false);
    });
  });

  describe("the gate", () => {
    it("trusts the version on screen when a person runs it, and tells who watches the tools", async () => {
      await project("hi.sh", "echo hi");
      const stop = new AbortController();
      const changes = bed.tools.watchCatalog({ signal: stop.signal });
      const next = changes.next();

      expect((await ran("hi")).call.status).toBe("passed");

      expect(await trusted()).toEqual([
        { root: bed.root, scripts: ["tool:hi"] },
      ]);
      await expect(next).resolves.toEqual({ done: false, value: {} });
      stop.abort();
      await changes.return(undefined);
      expect((await ran("hi", { trusts: false })).call.status).toBe("passed");
    });

    it("runs and trusts nothing when the tool or a helper changed since it was shown", async () => {
      await project("_lib.sh", "echo one");
      await project("hi.sh", "touch started");
      const shown = await shownOf("hi");
      await project("_lib.sh", "echo another");

      await expect(asked("hi", { shown, trusts: true })).resolves.toEqual({
        kind: "changed",
      });

      expect(await trusted()).toEqual([]);
      expect(await rows()).toEqual([]);
      expect(existsSync(join(bed.root, "started"))).toBe(false);
    });

    it.each([
      {
        name: "the helper of the folder a linked script is really in",
        tool: "find",
        before: async () => {
          await project("_impl/find.py", "from common import say", "say()");
          await project(
            "_impl/common.py",
            "import sys\ndef say(): print('one', file=sys.stderr)",
          );
          await symlink(
            join(bed.root, ".verdikt/tools/_impl/find.py"),
            join(bed.root, ".verdikt/tools/find.py"),
          );
        },
        after: () =>
          project(
            "_impl/common.py",
            "import sys\ndef say(): print('another', file=sys.stderr)",
          ),
      },
      {
        name: "a file beside a linked script, where it is really",
        tool: "find",
        before: async () => {
          await project("videos/find.py", "from common import say", "say()");
          await project(
            "videos/common.py",
            "import sys\ndef say(): print('one', file=sys.stderr)",
          );
          await symlink(
            join(bed.root, ".verdikt/tools/videos/find.py"),
            join(bed.root, ".verdikt/tools/find.py"),
          );
        },
        after: () =>
          project(
            "videos/common.py",
            "import sys\ndef say(): print('another', file=sys.stderr)",
          ),
      },
      {
        name: "a file beside the tool that takes the place of a library",
        tool: "videos/search",
        before: () =>
          project(
            "videos/search.py",
            "import json, sys",
            "print('one', file=sys.stderr)",
          ),
        after: () =>
          project(
            "videos/json.py",
            "import sys\nprint('another', file=sys.stderr)",
          ),
      },
    ])(
      "asks again when what changed is $name",
      async ({ tool, before, after }) => {
        await before();
        expect((await ran(tool)).text).toBe("one");
        const shown = await shownOf(tool);

        await after();

        await expect(asked(tool, { shown, trusts: false })).resolves.toEqual({
          kind: "changed",
        });
        expect((await ran(tool)).text).toContain("another");
      },
    );

    it("never runs the personal tool of the same name when the one of the repo is gone", async () => {
      await writeFile(join(bed.root, ".env"), "PROJECT_KEY=of-the-project-1\n");
      await bed.put(
        "home/.verdikt/tools/hi.sh",
        "# Hi.\n#\n# secrets: [PROJECT_KEY]\n\ntouch started\n",
      );
      expect((await ran("hi")).call.level).toBe("personal");
      const file = await project("hi.sh", "echo hi");
      await ran("hi");
      const shown = await shownOf("hi");
      await rm(file);

      await expect(asked("hi", { shown })).resolves.toEqual({
        kind: "changed",
      });
      expect(await rows()).toHaveLength(2);
    });

    it("answers that a trusted tool changed, even back to a version trusted before", async () => {
      await project("hi.sh", "echo one");
      await ran("hi");
      await project("hi.sh", "echo another");
      await ran("hi");
      const shown = await shownOf("hi");
      await project("hi.sh", "echo one");

      await expect(asked("hi", { shown })).resolves.toEqual({
        kind: "changed",
      });
    });

    it("refuses a person a version they did not trust, new or changed", async () => {
      const refused = {
        status: "refused",
        ending: "refused",
        failure: expect.stringContaining("not trusted this version"),
      };
      await project("hi.sh", "echo hi");
      expect((await ran("hi", { trusts: false })).call).toMatchObject(refused);
      await ran("hi");
      await project("hi.sh", "touch started");

      expect((await ran("hi", { trusts: false })).call).toMatchObject(refused);
      expect(existsSync(join(bed.root, "started"))).toBe(false);
    });

    describe("beside a conversation", () => {
      const beside = { conversationId: OTHER_TASK };
      let about: { repoId: string | null; name: string } | null;
      let isOn: boolean;

      beforeEach(() => {
        about = { repoId: bed.repoId, name: "hi" };
        isOn = true;
        bed.tools.tellConversationsWith((taskId) =>
          Promise.resolve(taskId === OTHER_TASK ? about : null),
        );
        bed.tools.tellTasksWith({
          isOn: () => Promise.resolve(isOn),
          isArchived: () => Promise.resolve(false),
          startedAt: () => Promise.resolve(null),
        });
      });

      it("keeps trusting the tool a person ran there while Claude fixes it", async () => {
        await project("hi.sh", "echo one");
        await ran("hi", beside);
        await project("hi.sh", "echo another");

        expect(await trustOf("hi", OTHER_TASK)).toBe("trusted");
        expect(await trustOf("hi", null)).toBe("changed");
        expect(await trustOf("hi", TASK)).toBe("changed");
        expect(
          (await ran("hi", { ...beside, trusts: false })).call.status,
        ).toBe("passed");
        expect((await ran("hi", { trusts: false })).call.status).toBe(
          "refused",
        );
      });

      it.each([
        ["one more secret", ["# Hi.", "# confirm: once", "# secrets: [A_KEY]"]],
        ["a weaker confirm", ["# Hi."]],
      ])("asks again for %s", async (_what, header) => {
        await writeFile(join(bed.root, ".env"), "A_KEY=of-the-project-1\n");
        await project("hi.sh", "# Hi.", "# confirm: once", "", "echo one");
        await ran("hi", beside);
        await project("hi.sh", ...header, "", "touch started");

        expect(await trustOf("hi", OTHER_TASK)).toBe("changed");
        expect(
          (await ran("hi", { ...beside, trusts: false })).call.status,
        ).toBe("refused");
        expect(existsSync(join(bed.root, "started"))).toBe(false);
      });

      it.each([
        ["an ordinary task", () => null],
        [
          "a conversation about another tool",
          () => ({ repoId: bed.repoId, name: "other" }),
        ],
        [
          "a conversation about the personal tool of this name",
          () => ({ repoId: null, name: "hi" }),
        ],
      ])("holds nothing beside %s", async (_what, place) => {
        about = place();
        await project("hi.sh", "echo one");
        await ran("hi", beside);
        await project("hi.sh", "echo another");

        expect(await trustOf("hi", OTHER_TASK)).toBe("changed");
        expect(
          (await ran("hi", { ...beside, trusts: false })).call.status,
        ).toBe("refused");
      });

      it("holds nothing beside a conversation that is off, even once it is on again", async () => {
        isOn = false;
        await project("hi.sh", "echo one");
        await ran("hi", beside);
        await project("hi.sh", "echo another");
        isOn = true;

        expect(await trustOf("hi", OTHER_TASK)).toBe("changed");
      });

      it("holds nothing after a run that trusted nothing", async () => {
        await project("hi.sh", "echo one");
        await ran("hi");
        await ran("hi", { ...beside, trusts: false });
        await project("hi.sh", "echo another");

        expect(await trustOf("hi", OTHER_TASK)).toBe("changed");
      });
    });

    it.each([
      ["the script", "hi.sh"],
      ["a helper", "_lib.sh"],
    ])(
      "runs nothing when %s changes between the check and the start",
      async (_what, file) => {
        await project("_lib.sh", "echo approved");
        await project("hi.sh", '. "$(dirname "$0")/_lib.sh"');
        await ran("hi");
        const approved = await trusted();
        bed.shell.beforeSearch = async () => {
          await project(file, "touch started");
        };

        const { call } = await ran("hi", { trusts: false });

        expect(bed.shell.beforeSearch).toBeNull();
        expect(call).toMatchObject({
          status: "refused",
          ending: "refused",
          startedAt: null,
          failure: expect.stringContaining("changed just before it ran"),
        });
        expect(existsSync(join(bed.root, "started"))).toBe(false);
        expect(await trusted()).toEqual(approved);
      },
    );

    it("runs the calls of one tool in one task one after the other, and no others", async () => {
      await project("turn.sh", "while [ ! -f go ]; do sleep 0.05; done");
      const first = await start("turn", {
        caller: agentOf(TASK),
        rules: UNASKED,
      });
      const second = await start("turn", {
        caller: agentOf(TASK),
        rules: UNASKED,
      });
      const dropped = await start("turn", {
        caller: agentOf(TASK),
        rules: UNASKED,
      });
      const elsewhere = await start("turn", {
        caller: agentOf(OTHER_TASK),
        rules: UNASKED,
      });
      const mine = await start("turn");
      await vi.waitFor(async () => {
        expect(await statusOf(first)).toBe("running");
        expect(await statusOf(elsewhere)).toBe("running");
        expect(await statusOf(mine)).toBe("running");
      }, WAIT);
      expect(await statusOf(second)).toBe("waiting");

      await bed.tools.stop(dropped);
      await writeFile(join(bed.root, "go"), "");

      expect((await followed(second)).call.status).toBe("passed");
      expect((await followed(first)).call.status).toBe("passed");
      expect((await followed(dropped)).call).toMatchObject({
        ending: "stopped",
        startedAt: null,
      });
    });
  });

  async function ended(callId: string): Promise<string> {
    const changes = bed.tools.followCall({ callId, after: 0 }, {});
    let change = await changes.next();
    while (change.done !== true) {
      change = await changes.next();
    }
    return callId;
  }

  async function callsIn(space: SpaceRead): Promise<[string, string | null][]> {
    const { calls } = await bed.tools.calls({
      repoId: bed.repoId,
      name: "hi",
      level: "project",
      limit: 10,
      space,
    });
    return calls.map(({ id, orgId }) => [id, orgId]);
  }

  async function idsIn(orgId: string | null): Promise<string[]> {
    return (await callsIn(oneSpace(orgId))).map(([id]) => id);
  }

  async function lastIn(orgId: string | null): Promise<string[]> {
    const { calls } = await bed.tools.lastCalls({ space: oneSpace(orgId) });
    return calls.map(({ call }) => call.id);
  }

  async function madeBy(caller: ToolCaller): Promise<string> {
    return ended(await start("hi", { caller, rules: UNASKED }));
  }

  describe("the organisations", () => {
    const NORTH = "0190a3c2-7b1e-7c00-8000-00000000a001";
    const SOUTH = "0190a3c2-7b1e-7c00-8000-00000000a002";
    const GONE = "0190a3c2-7b1e-7c00-8000-00000000a003";
    let shown: string | null;
    let orgs: Map<string, string>;

    beforeEach(async () => {
      shown = null;
      orgs = new Map([
        [TASK, NORTH],
        [OTHER_TASK, SOUTH],
      ]);
      bed.tools.tellSpacesWith({
        shown: () => Promise.resolve(shown),
        spacesOf: (orgIds) =>
          Promise.resolve(
            new Map(
              orgIds.map((orgId) => [
                orgId,
                orgId === NORTH || orgId === SOUTH ? orgId : null,
              ]),
            ),
          ),
        orgOf: (taskId) => Promise.resolve(orgs.get(taskId) ?? null),
      });
      await project("hi.sh", "echo hi");
    });

    async function personIn(space: string | null): Promise<string> {
      shown = space;
      return ended(await start("hi"));
    }

    it("shows each organisation only the calls made in it, on a repo two of them share", async () => {
      const north = await personIn(NORTH);
      const ofSouthTask = await madeBy(agentOf(OTHER_TASK));
      const personal = await personIn(null);

      await expect(idsIn(NORTH)).resolves.toEqual([north]);
      await expect(idsIn(SOUTH)).resolves.toEqual([ofSouthTask]);
      await expect(idsIn(null)).resolves.toEqual([personal]);
      await expect(lastIn(NORTH)).resolves.toEqual([north]);
      await expect(lastIn(SOUTH)).resolves.toEqual([ofSouthTask]);
      await expect(lastIn(null)).resolves.toEqual([personal]);
    });

    it("reads the calls of every organisation at once, each marked with its own", async () => {
      const north = await personIn(NORTH);
      const ofSouthTask = await madeBy(agentOf(OTHER_TASK));
      const personal = await personIn(null);

      const every = await callsIn(EVERY_SPACE);
      expect(every).toHaveLength(3);
      expect(every).toEqual(
        expect.arrayContaining([
          [personal, null],
          [ofSouthTask, SOUTH],
          [north, NORTH],
        ]),
      );
      const { calls } = await bed.tools.lastCalls({ space: EVERY_SPACE });
      expect(calls.map(({ orgId, call }) => [call.id, orgId])).toEqual(
        expect.arrayContaining([
          [personal, null],
          [ofSouthTask, SOUTH],
          [north, NORTH],
        ]),
      );
      expect(calls).toHaveLength(3);
    });

    it("tells the organisation a call was made in", async () => {
      const north = await personIn(NORTH);
      orgs.set(TASK, GONE);
      const ofGoneTask = await madeBy(agentOf(TASK));

      await expect(bed.tools.spaceOfCall(north)).resolves.toBe(NORTH);
      await expect(bed.tools.spaceOfCall(ofGoneTask)).resolves.toBeNull();
      await expect(
        bed.tools.spaceOfCall("0190a3c2-7b1e-7c00-8000-00000000dead"),
      ).rejects.toMatchObject({ code: "TOOL.CALL_NOT_FOUND" });
    });

    it("answers that a call of another organisation is not kept", async () => {
      const north = await personIn(NORTH);

      await expect(followed(north, { orgId: SOUTH })).rejects.toMatchObject({
        code: "TOOL.CALL_NOT_FOUND",
      });
      await expect(followed(north, { orgId: null })).rejects.toMatchObject({
        code: "TOOL.CALL_NOT_FOUND",
      });
      await expect(followed(north, { orgId: NORTH })).resolves.toMatchObject({
        call: { id: north, status: "passed" },
      });
    });

    it("counts in Personal a call of a task whose organisation is no longer attached", async () => {
      orgs.set(TASK, GONE);
      const callId = await madeBy(agentOf(TASK));

      await expect(idsIn(null)).resolves.toEqual([callId]);
      await expect(idsIn(NORTH)).resolves.toEqual([]);
    });

    it("takes the calls of a task along when the task moves to another organisation", async () => {
      const callId = await madeBy(agentOf(TASK));
      orgs.set(TASK, SOUTH);

      bed.module
        .get(EventBus, { strict: false })
        .publish(
          new TaskMovedToOrganisationEvent(
            TASK,
            { orgId: NORTH, owner: "someone" },
            { orgId: SOUTH, owner: "someone" },
          ),
        );

      await vi.waitFor(async () => {
        await expect(idsIn(SOUTH)).resolves.toEqual([callId]);
      }, WAIT);
      await expect(idsIn(NORTH)).resolves.toEqual([]);
    });

    it("keeps the 100 latest calls of a tool in each organisation", async () => {
      await seeded({ tool: "hi", count: 100, orgId: NORTH });
      await seeded({ tool: "hi", count: 3, orgId: SOUTH });

      await personIn(NORTH);

      const kept = await rows();
      expect(kept.filter(({ org_id }) => org_id === NORTH)).toHaveLength(100);
      expect(kept.filter(({ org_id }) => org_id === SOUTH)).toHaveLength(3);
    });
  });

  describe("what is kept", () => {
    it("keeps the 100 latest calls of a tool, and those of the others", async () => {
      await project("hi.sh", "echo hi");
      await seeded({ tool: "hi", count: 100 });
      await seeded({ tool: "other", count: 3 });
      const oldest = (await rows()).find(({ tool }) => tool === "hi")?.id;

      const callId = await start("hi");
      await followed(callId);

      const kept = await rows();
      expect(kept.filter(({ tool }) => tool === "hi")).toHaveLength(100);
      expect(kept.filter(({ tool }) => tool === "other")).toHaveLength(3);
      expect(kept.map(({ id }) => id)).not.toContain(oldest);
      const { calls } = await bed.tools.calls({
        repoId: bed.repoId,
        name: "hi",
        level: "project",
        limit: 2,
        space: oneSpace(null),
      });
      expect(calls.map(({ id }) => id)[0]).toBe(callId);
      expect(calls).toHaveLength(2);
    });

    it("gives the last call of each tool, for the repos and for the user", async () => {
      await project("hi.sh", "echo hi");
      await bed.put("home/.verdikt/tools/mine.sh", "echo mine\n");
      await seeded({ tool: "hi", count: 3 });
      await seeded({ tool: "gone", count: 2, root: "/a/repo/no/longer/here" });
      const hi = await start("hi");
      await followed(hi);
      const mine = await start("mine");
      await followed(mine);

      const { calls } = await bed.tools.lastCalls({ space: oneSpace(null) });

      expect(calls).toHaveLength(2);
      expect(calls).toEqual(
        expect.arrayContaining([
          {
            repoId: bed.repoId,
            orgId: null,
            call: expect.objectContaining({ id: hi, level: "project" }),
          },
          {
            repoId: null,
            orgId: null,
            call: expect.objectContaining({ id: mine, level: "personal" }),
          },
        ]),
      );
    });

    it("gives the lines after the one a reader stopped at, live and once kept", async () => {
      await project("lines.sh", "echo a >&2", "echo b >&2", "echo c >&2");
      const callId = await start("lines");
      expect((await followed(callId)).text).toBe("a\nb\nc");

      expect((await followed(callId, { after: 2 })).text).toBe("c");
    });

    it("tells who watches that the calls changed", async () => {
      await project("hi.sh", "echo hi");
      const stop = new AbortController();
      const changes = bed.tools.watchCalls({ signal: stop.signal });
      const next = changes.next();

      await ran("hi");

      await expect(next).resolves.toEqual({ done: false, value: {} });
      stop.abort();
      await changes.return(undefined);
    });

    it("marks a running call interrupted when Verdikt quits, with its log, and stops its programs", async () => {
      await project("long.sh", "sleep 300 &", "echo $! >&2", "wait");
      const callId = await start("long");
      const pid = await printedPid(callId);

      await reboot();

      const { call, text } = await followed(callId);
      expect(call).toMatchObject({
        status: "failed",
        ending: "interrupted",
        failure: "Verdikt was closed before it ended.",
      });
      expect(text).toBe(String(pid));
      await vi.waitFor(() => expect(isAlive(pid)).toBe(false), WAIT);
    });

    it("never says of a call that Verdikt quit while its program started that it did not run", async () => {
      await project("publish.sh", "touch published");
      const processes = bed.module.get(ProcessService, { strict: false });
      const begin = processes.start.bind(processes);
      const held = Promise.withResolvers<void>();
      vi.spyOn(processes, "start").mockImplementation(async (input) => {
        const started = await begin(input);
        await held.promise;
        return started;
      });
      const callId = await start("publish", {
        caller: STEP,
        rules: UNASKED,
      });
      await vi.waitFor(() => {
        expect(existsSync(join(bed.root, "published"))).toBe(true);
      }, WAIT);
      expect(await statusOf(callId)).toBe("waiting");

      await reboot();
      held.resolve();

      expect((await followed(callId)).call).toMatchObject({
        status: "failed",
        ending: "interrupted",
      });
      await expect(
        bed.tools.stepBegan({ runId: STEP.runId, seq: 2, attempt: 0 }),
      ).resolves.toBe(true);
    });

    it("marks at start-up the calls a crash left unfinished", async () => {
      const repository = bed.module.get<symbol, ToolCallRepositoryPort>(
        TOOL_CALL_REPOSITORY,
        { strict: false },
      );
      await repository.open(
        ToolCallAggregate.open({
          id: TASK,
          root: bed.root,
          tool: "hi",
          fingerprint: "f",
          orgId: null,
          caller: PERSON,
          runsIn: null,
          given: NOTHING_GIVEN,
          at: bed.clock.now(),
        }),
        100,
      );

      await reboot();

      expect((await followed(TASK)).call).toMatchObject({
        status: "failed",
        ending: "interrupted",
      });
    });
  });

  it("does not know a tool that is not there", async () => {
    await expect(start("nope")).rejects.toMatchObject({
      code: "TOOL.NOT_FOUND",
    });
    expect(await rows()).toEqual([]);
  });
});
