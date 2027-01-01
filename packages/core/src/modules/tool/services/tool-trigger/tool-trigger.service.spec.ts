import { existsSync } from "node:fs";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";

import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import {
  TOOL_DB,
  type ToolDb,
} from "@repo/core/modules/tool/database/tool.tables";
import { USUAL_RULES } from "@repo/core/modules/tool/domain/tool-call/tool-call.types";
import { ToolProcessService } from "@repo/core/modules/tool/services/tool-process/tool-process.service";
import type {
  TriggerAnswer,
  TriggerTool,
  TriggerToolRef,
} from "@repo/core/modules/tool/tool.service";
import { disconnectBedRepo } from "@repo/core/test-utils/flow-testing";
import {
  bootRealTools,
  type RealToolBed,
  realToolsFolder,
} from "@repo/core/test-utils/real-tool-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SLOW_MS = 30_000;
const NAME = "watch/ready";
const REF: TriggerToolRef = { level: "personal", repoId: null, name: NAME };
const SINCE = new Date("2026-03-01T10:00:00Z");
const SECRET = "sk-very-secret-9876";
const NONE: TriggerAnswer = { kind: "read", me: null, events: [] };
const PRINTS_NONE = `echo '{"events": []}'`;

function prints(title: string): string {
  return `printf '{"events": [{"id": "e1", "title": "${title} %s"}]}' "$(basename "$PWD")"`;
}

describe("ToolTriggerService", { timeout: SLOW_MS }, () => {
  let top: string;
  let bed: RealToolBed;
  let isOpen: boolean;

  beforeEach(async () => {
    top = await realToolsFolder();
    bed = await bootRealTools({ top });
    isOpen = true;
  });

  async function close(): Promise<void> {
    if (isOpen) {
      isOpen = false;
      await bed.module.close();
    }
  }

  afterEach(async () => {
    await close();
    await rm(top, { recursive: true, force: true });
  });

  function inHome(file: string): string {
    return join(top, "home", file);
  }

  async function put(lines: readonly string[], header: readonly string[] = []) {
    await bed.put(
      `home/.verdikt/tools/${NAME}.sh`,
      [
        "#!/bin/sh",
        "# Finds.",
        "# trigger: true",
        ...header,
        ...lines,
        "",
      ].join("\n"),
    );
  }

  async function found(): Promise<TriggerTool> {
    const tool = await bed.tools.triggerTool(REF);
    if (tool === null) {
      throw new Error("the tool is not offered");
    }
    return tool;
  }

  async function trust(): Promise<void> {
    await bed.tools.trustTrigger(REF, (await found()).fingerprint);
  }

  async function putTrusted(
    lines: readonly string[],
    header: readonly string[] = [],
  ): Promise<void> {
    await put(lines, header);
    await trust();
  }

  function read(values: Record<string, string[]> = {}): Promise<TriggerAnswer> {
    return bed.tools.readTrigger({ tool: REF, values, since: SINCE });
  }

  async function notStarted(): Promise<TriggerAnswer> {
    const answer = await read();
    if (existsSync(inHome("started"))) {
      throw new Error("the script ran");
    }
    return answer;
  }

  function rows() {
    return bed.module
      .get<symbol, ToolDb>(TOOL_DB, { strict: false })
      .selectFrom("tool_call")
      .selectAll()
      .execute();
  }

  async function keepSecret(): Promise<void> {
    const kept = await bed.module
      .get(FlowSecretService, { strict: false })
      .set({ name: "WATCH_KEY", value: SECRET, flows: null, tools: [] });
    expect(kept).toEqual({ state: "set" });
  }

  describe("the tools it offers", () => {
    it("says whether each secret it needs is there, and never its value", async () => {
      await keepSecret();
      await put([PRINTS_NONE], ["# secrets: [WATCH_KEY, OTHER_KEY]"]);

      const [tool] = await bed.tools.triggerTools();

      expect(tool?.secrets).toEqual([
        { name: "WATCH_KEY", found: "device", ready: true },
        { name: "OTHER_KEY", found: "missing", ready: false },
      ]);
      expect((await found()).secrets).toEqual(tool?.secrets);
      expect(JSON.stringify(tool)).not.toContain(SECRET);
    });

    it("lists the tools that say trigger: true, those of each repo too, with the fields of an event", async () => {
      await put(
        [PRINTS_NONE],
        ["# inputs:", "#   team: { type: text }", "# outputs: [by, url]"],
      );
      await bed.put("home/.verdikt/tools/other.sh", "#!/bin/sh\n# Other.\n");
      await bed.put(
        "a repo/.verdikt/tools/shared.sh",
        "#!/bin/sh\n# Shared.\n# trigger: true\n",
      );

      await expect(bed.tools.triggerTools()).resolves.toMatchObject([
        { name: "shared", level: "project", repoId: bed.repoId, trust: "new" },
        {
          name: NAME,
          level: "personal",
          description: "Finds.",
          inputs: [{ name: "team" }],
          fields: [{ name: "url" }],
          saysWhoActed: true,
          trust: "new",
          problem: null,
        },
      ]);
    });

    it("trusts the version that was shown, and no other", async () => {
      await put([PRINTS_NONE]);
      const { fingerprint } = await found();
      await put(["echo changed"]);

      await expect(bed.tools.trustTrigger(REF, fingerprint)).resolves.toBe(
        false,
      );
      expect((await found()).trust).toBe("new");
    });
  });

  describe("a tool of a repo", () => {
    const AT = `a repo/.verdikt/tools/${NAME}.sh`;
    const HEADER = ["#!/bin/sh", "# Finds.", "# trigger: true"];

    function ofRepo(): TriggerToolRef {
      return { level: "project", repoId: bed.repoId, name: NAME };
    }

    async function putInRepo(...lines: string[]): Promise<void> {
      await bed.put(AT, [...HEADER, ...lines, ""].join("\n"));
    }

    async function trustInRepo(): Promise<void> {
      const tool = await bed.tools.triggerTool(ofRepo());
      await expect(
        bed.tools.trustTrigger(ofRepo(), tool?.fingerprint ?? ""),
      ).resolves.toBe(true);
    }

    function readInRepo(): Promise<TriggerAnswer> {
      return bed.tools.readTrigger({
        tool: ofRepo(),
        values: {},
        since: SINCE,
      });
    }

    it("runs in the main checkout, beside the personal tool of its name", async () => {
      await putTrusted([prints("mine in")]);
      await putInRepo(prints("project in"));

      await expect(readInRepo()).resolves.toMatchObject({
        kind: "not-run",
        reason: "untrusted",
      });
      await trustInRepo();

      await expect(readInRepo()).resolves.toMatchObject({
        events: [{ title: "project in a repo" }],
      });
      await expect(read()).resolves.toMatchObject({
        events: [{ title: "mine in home" }],
      });
    });

    it("waits to be trusted again once a new version is pulled", async () => {
      await putInRepo(PRINTS_NONE);
      await trustInRepo();
      await putInRepo(PRINTS_NONE, "true");

      await expect(readInRepo()).resolves.toMatchObject({
        kind: "not-run",
        reason: "changed",
      });
    });

    it("never gives its place to the personal tool of its name", async () => {
      await putTrusted([prints("mine in")]);
      const { fingerprint } = await found();

      await expect(bed.tools.triggerTool(ofRepo())).resolves.toBeNull();
      await expect(bed.tools.trustTrigger(ofRepo(), fingerprint)).resolves.toBe(
        false,
      );
      await expect(readInRepo()).resolves.toMatchObject({
        kind: "not-run",
        reason: "missing",
      });
    });

    it("is missing once its repo is disconnected, or not known here", async () => {
      await putInRepo(PRINTS_NONE);
      await trustInRepo();
      await disconnectBedRepo(bed);

      await expect(readInRepo()).resolves.toMatchObject({
        kind: "not-run",
        reason: "missing",
      });
      await expect(
        bed.tools.triggerTool({ ...ofRepo(), repoId: null }),
      ).resolves.toBeNull();
      await expect(bed.tools.triggerTools()).resolves.toEqual([]);
    });

    it("finds its secret in the .env of the repo", async () => {
      await bed.put("a repo/.env", `WATCH_KEY=${SECRET}\n`);
      await bed.put(
        AT,
        [...HEADER, "# secrets: [WATCH_KEY]", PRINTS_NONE, ""].join("\n"),
      );
      await trustInRepo();

      expect((await bed.tools.triggerTool(ofRepo()))?.secrets).toMatchObject([
        { name: "WATCH_KEY", ready: true },
      ]);
      await expect(readInRepo()).resolves.toEqual(NONE);
    });
  });

  describe("a run", () => {
    it("gives the values and since when to look, and reads the events", async () => {
      await putTrusted(
        [
          `printf '{"me": "u1", "events": [{"id": "e1", "title": "%s %s", "url": "x"}]}' "$2" "$VERDIKT_SINCE"`,
        ],
        ["# inputs:", "#   team: { type: text }", "# outputs: [url]"],
      );

      await expect(read({ team: ["api"] })).resolves.toEqual({
        kind: "read",
        me: "u1",
        events: [
          {
            id: "e1",
            title: "api 2026-03-01T10:00:00.000Z",
            at: null,
            by: null,
            fields: { url: "x" },
          },
        ],
      });
    });

    it("reads a list longer than what a tool call keeps of a value, whole", async () => {
      const events = Array.from({ length: 2000 }, (_, index) => ({
        id: `e${String(index)}`,
        title: "t".repeat(100),
      }));
      const json = JSON.stringify({ events });
      expect(json.length).toBeGreaterThan(200 * 1024);
      await bed.put("home/events.json", json);
      await putTrusted(['cat "$HOME/events.json"']);

      const answer = await read();

      expect(answer.kind === "read" && answer.events).toHaveLength(2000);
    });

    it("refuses more than 1 MiB", async () => {
      await putTrusted([
        "head -c 1100000 /dev/zero | tr '\\0' ' '",
        PRINTS_NONE,
      ]);

      await expect(read()).resolves.toEqual({
        kind: "broken",
        failure:
          "It printed more than 1 MiB on stdout, so its events cannot be read.",
      });
    });

    it("hides a secret in the events and in what a failed run says", async () => {
      await keepSecret();
      const header = ["# secrets: [WATCH_KEY]"];
      await putTrusted(
        [`echo '{"events": [{"id": "1", "title": "'"$WATCH_KEY"'"}]}'`],
        header,
      );
      await expect(read()).resolves.toMatchObject({
        events: [{ title: "•••• WATCH_KEY" }],
      });

      await putTrusted(['echo "bad $WATCH_KEY" >&2', "exit 77"], header);
      await expect(read()).resolves.toEqual({
        kind: "key-refused",
        failure: "bad •••• WATCH_KEY",
      });
    });

    it.each([
      [77, "key-refused"],
      [69, "down"],
      [75, "down"],
      [1, "broken"],
    ])("tells what exit code %i means", async (code, kind) => {
      await putTrusted(['echo "why" >&2', `exit ${String(code)}`]);

      await expect(read()).resolves.toEqual({ kind, failure: "why" });
    });

    it("says that an answer it cannot read is broken", async () => {
      await putTrusted(["echo hello"]);

      await expect(read()).resolves.toEqual({
        kind: "broken",
        failure: "It printed no JSON object on stdout.",
      });
    });

    it("says that a script no program can run is broken", async () => {
      await bed.put(
        `home/.verdikt/tools/${NAME}`,
        "#!/usr/bin/env no-such-program\n# Finds.\n# trigger: true\n",
      );
      await trust();

      await expect(read()).resolves.toEqual({
        kind: "broken",
        failure: "no-such-program is not on your PATH.",
      });
    });

    it("stops it at the time limit of its header, and counts the service as down", async () => {
      await putTrusted(["sleep 60"], ["# timeout: 1s"]);

      await expect(read()).resolves.toEqual({
        kind: "down",
        failure: "It was stopped after 1 second, its time limit.",
      });
    });

    it("gives it 60 seconds at most, whatever its header says", async () => {
      await putTrusted([PRINTS_NONE], ["# timeout: 5m"]);
      const run = vi.spyOn(
        bed.module.get(ToolProcessService, { strict: false }),
        "run",
      );

      await expect(read()).resolves.toEqual(NONE);
      expect(run.mock.calls.map(([{ timeoutMs }]) => timeoutMs)).toEqual([
        60_000,
      ]);
    });

    it("says that it was stopped when Verdikt closes, not that it failed", async () => {
      await putTrusted(['touch "$HOME/started"', "sleep 60"]);
      const answer = read();
      await vi.waitFor(() => {
        expect(existsSync(inHome("started"))).toBe(true);
      });

      await close();

      await expect(answer).resolves.toEqual({ kind: "stopped" });
    });
  });

  describe("before it runs", () => {
    const TOUCHES = ['touch "$HOME/started"', PRINTS_NONE];

    it("says that the tool is missing", async () => {
      await expect(notStarted()).resolves.toEqual({
        kind: "not-run",
        reason: "missing",
        failure: `${NAME} does not exist.`,
      });
    });

    it("says that a tool is no trigger tool any more", async () => {
      await bed.put(
        `home/.verdikt/tools/${NAME}.sh`,
        ["#!/bin/sh", "# Finds.", ...TOUCHES].join("\n"),
      );
      const page = await bed.tools.get({ repoId: null, name: NAME });
      await bed.tools.trustTrigger(REF, page?.approval.fingerprint ?? "");

      await expect(notStarted()).resolves.toEqual({
        kind: "not-run",
        reason: "missing",
        failure: `${NAME} no longer says \`trigger: true\`.`,
      });
    });

    it("tells a tool nobody trusted from one that changed since", async () => {
      await put(TOUCHES);
      await expect(notStarted()).resolves.toMatchObject({
        kind: "not-run",
        reason: "untrusted",
      });

      await trust();
      await put([...TOUCHES, "true"]);
      await expect(notStarted()).resolves.toMatchObject({
        kind: "not-run",
        reason: "changed",
      });
    });

    it.each([
      [false, { kind: "not-run", reason: "changed" }],
      [true, NONE],
    ])(
      "never runs a version other than the one it checked, when the new one is trusted: %s",
      async (isTrusted, answer) => {
        const write = async (...lines: string[]): Promise<void> => {
          await bed.put(
            `home/.verdikt/tools/${NAME}.sh`,
            ["#!/usr/bin/env sh", "# Finds.", "# trigger: true", ...lines].join(
              "\n",
            ),
          );
        };
        await write(...TOUCHES);
        await trust();
        bed.shell.beforeSearch = async () => {
          await write(PRINTS_NONE);
          if (isTrusted) {
            await trust();
          }
        };

        await expect(notStarted()).resolves.toMatchObject(answer);
      },
    );

    it("says which secret is missing", async () => {
      await putTrusted(TOUCHES, ["# secrets: [WATCH_KEY]"]);

      await expect(notStarted()).resolves.toEqual({
        kind: "not-run",
        reason: "secret-missing",
        failure: "WATCH_KEY is missing.",
      });
    });

    it("says that a header it cannot read, or values that do not fit, are broken", async () => {
      await putTrusted(TOUCHES, ["# confirm: true"]);
      await expect(notStarted()).resolves.toMatchObject({
        kind: "broken",
        failure: expect.stringMatching(/^Line 4: /u),
      });

      await putTrusted(TOUCHES, [
        "# inputs:",
        "#   team: { type: text, required: true }",
      ]);
      await expect(notStarted()).resolves.toMatchObject({ kind: "broken" });
    });
  });

  describe("beside the tool calls", () => {
    it("keeps nothing of a run, wakes nobody who watches and does not keep the computer awake", async () => {
      await putTrusted([
        'touch "$HOME/started"',
        'while [ ! -f "$HOME/go" ]; do sleep 0.02; done',
        PRINTS_NONE,
      ]);
      const stop = new AbortController();
      const woken = vi.fn(() => null);
      const watching = bed.tools
        .watchCalls({ signal: stop.signal })
        .next()
        .then(({ done }) => (done === true ? null : woken()));

      const answer = read();
      await vi.waitFor(() => {
        expect(existsSync(inHome("started"))).toBe(true);
      });
      expect(bed.tools.isAnyCallRunning()).toBe(false);
      await bed.put("home/go", "");

      await expect(answer).resolves.toEqual(NONE);
      stop.abort();
      await watching;
      expect(woken).not.toHaveBeenCalled();
      await expect(rows()).resolves.toEqual([]);
    });

    it("lets a person run it by hand, whose call names no output of its own", async () => {
      await putTrusted(
        ['echo "$VERDIKT_SINCE" > "$HOME/since"', PRINTS_NONE],
        ["# outputs: [url]"],
      );

      const started = await bed.tools.run({
        repoId: null,
        name: NAME,
        worktree: null,
        given: { values: {}, arguments: [] },
        shown: null,
        caller: { kind: "person" },
        rules: USUAL_RULES,
        trusts: false,
      });
      const callId = started.kind === "started" ? started.callId : "";
      let status: string | null = null;
      for await (const { call } of bed.tools.watchCall(
        { callId, after: 0 },
        {},
      )) {
        status = call?.status ?? status;
      }

      expect(status).toBe("passed");
      expect(await readFile(inHome("since"), "utf8")).toBe("\n");
      await expect(rows()).resolves.toHaveLength(1);
    });
  });
});
