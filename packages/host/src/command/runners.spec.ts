import { AT_THE_TERMINAL } from "@repo/host/command/actor";
import { CardRunner } from "@repo/host/command/card-runner";
import { CommandPlace } from "@repo/host/command/command-place";
import type {
  CommandPlan,
  ObjectKind,
  RunnerPlace,
} from "@repo/host/command/command-plan";
import { COMMAND_TREE } from "@repo/host/command/command-tree";
import { CommandLineReader } from "@repo/host/command/command-words";
import { HostProcedures } from "@repo/host/command/host-procedures";
import type { NamedObject } from "@repo/host/command/object-names";
import { runnerOf } from "@repo/host/command/runners/index";
import { SpaceBoundary } from "@repo/host/command/space-boundary";
import { hostRouter } from "@repo/host/rpc/host.router";
import { type CommandBed, bootCommands } from "@repo/host/test/command-testing";
import { createUuidV7 } from "@repo/sdk/uuid-v7";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const reader = new CommandLineReader(COMMAND_TREE);
const NOT_AN_ID: ReadonlySet<ObjectKind> = new Set(["document", "flow"]);

function wordsOf(example: string): string[] {
  return [...example.matchAll(/'([^']*)'|"([^"]*)"|(\S+)/gu)]
    .map(([, single, double, bare]) => single ?? double ?? bare ?? "")
    .slice(1);
}

function namedAs(kind: ObjectKind, word: string): NamedObject {
  if (kind === "step") {
    return { id: "1", title: word };
  }
  return { id: NOT_AN_ID.has(kind) ? word : createUuidV7(), title: word };
}

describe("the runners", () => {
  let bed: CommandBed;
  let procedures: HostProcedures;

  beforeAll(async () => {
    bed = await bootCommands();
    procedures = new HostProcedures(
      hostRouter,
      bed.services,
      COMMAND_TREE,
      bed.desktop,
    );
  });

  afterAll(async () => {
    await bed.close();
  });

  function placeWithEverything(): RunnerPlace {
    const place = new CommandPlace({
      actor: AT_THE_TERMINAL,
      rights: {
        taskId: null,
        label: "",
        permissionMode: "own",
        sandboxed: false,
      },
      request: {
        v: 1,
        token: null,
        argv: [],
        cwd: "/",
        pid: 1,
        stdin: null,
        tty: false,
        width: null,
        name: "verdikt",
      },
      signal: new AbortController().signal,
      minted: [],
      say: () => undefined,
      procedures,
      boundary: new SpaceBoundary(AT_THE_TERMINAL, bed.spaces),
      sessions: bed.services.sessions,
      questions: bed.questions,
    });
    const { flow } = place.host;
    const steps = [
      {
        id: "tests",
        kind: "skill",
        status: "failed",
        stepRuns: [{ seq: 1, round: 0, item: null, status: "failed" }],
      },
    ];
    const run = {
      runId: createUuidV7(),
      status: "failed",
      stop: { kind: "failed" },
      missing: ["url"],
    };
    const played = new Map<string | symbol, unknown>([
      ["stepsOfRun", () => Promise.resolve({ inputs: [], steps })],
      ["runStep", () => Promise.resolve({ taskId: createUuidV7(), run })],
    ]);
    const flowWithRun = new Proxy(flow, {
      get: (target, name) => played.get(name) ?? Reflect.get(target, name),
    });
    Reflect.set(
      place,
      "host",
      new Proxy(place.host, {
        get: (target, name) =>
          name === "flow" ? flowWithRun : Reflect.get(target, name),
      }),
    );
    Reflect.set(place, "names", {
      find: (kind: ObjectKind, named: string | { word: string }) =>
        Promise.resolve(
          namedAs(kind, typeof named === "string" ? named : named.word),
        ),
      own: (kind: ObjectKind) => Promise.resolve(namedAs(kind, "own")),
      organization: (word: string | null) =>
        Promise.resolve(namedAs("organization", word ?? "shown")),
      run: (word: string | null) =>
        Promise.resolve(namedAs("run", word ?? "latest")),
    });
    return place;
  }

  it("exist for every command", () => {
    const missing = COMMAND_TREE.entries.filter(
      ({ name }) => runnerOf(name) === null,
    );
    expect(missing).toEqual([]);
  });

  const built = COMMAND_TREE.entries.filter(
    ({ name }) => runnerOf(name) instanceof CardRunner,
  );

  it.each(built.map((entry) => [entry.name, entry] as const))(
    "%s: its example plans calls its procedures accept",
    async (name, { card }) => {
      const line = reader.read(wordsOf(card.example));
      const plan: CommandPlan | undefined = await runnerOf(name)?.plan({
        words: line.words,
        options: line.options,
        shared: line.shared,
        line,
        at: placeWithEverything(),
      });
      if (plan?.kind !== "do") {
        throw new Error("it plans no call");
      }
      expect(plan.calls.length).toBeGreaterThan(0);
      for (const call of plan.calls) {
        await procedures.refuseIfWrong(call, "");
      }
    },
  );

  const optioned = built.flatMap(({ name, card }) =>
    [
      ...Object.entries(card.options ?? {}).map(([option, { value }]) =>
        value === undefined ? [`--${option}`] : [`--${option}`, "7"],
      ),
      ...(card.takes ?? []).flatMap((shared) =>
        shared === "watch" || shared === "wait" ? [[`--${shared}`]] : [],
      ),
    ].flatMap(([option = "", ...value]) =>
      card.example.includes(option)
        ? []
        : [
            {
              option: `${name} ${option}`,
              argv: [...wordsOf(card.example), option, ...value],
            },
          ],
    ),
  );

  it.each(optioned)("$option: is not left aside", async ({ argv }) => {
    const line = reader.read(argv);
    const plan = runnerOf(line.entry.name)?.plan({
      words: line.words,
      options: line.options,
      shared: line.shared,
      line,
      at: placeWithEverything(),
    });
    await expect(plan).resolves.toBeDefined();
  });
});
