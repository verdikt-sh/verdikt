import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";

import { StorageMovingService } from "@repo/core/modules/storage-move/services/storage-moving/storage-moving.service";
import { SIDE_SESSION } from "@repo/core/test-utils/side-files-testing";
import {
  bootStorageMoves,
  type StorageMoveBed,
} from "@repo/core/test-utils/storage-move-testing";
import * as fc from "fast-check";
import { describe, expect, it, vi } from "vitest";

const RUNS = Number(process.env.VERDIKT_MOVE_FILES_RUNS ?? "25");

const TIMEOUT_MS = Math.max(120_000, RUNS * 3000);

const WHOLE =
  '{"type":"user","text":"one"}\n{"type":"assistant","text":"two"}\n';

const SIDE = "tool-results/call-1.txt";

const OUTPUT = "a large output\n";

const STOPPED = "the app was stopped";

const { disk, cut } = vi.hoisted(() => {
  const held: { left: number | null; isDead: boolean } = {
    left: null,
    isDead: false,
  };
  return {
    disk: held,
    cut:
      <Input extends unknown[], Output>(
        work: (...input: Input) => Promise<Output>,
      ) =>
      async (...input: Input): Promise<Output> => {
        held.isDead ||= held.left === 0;
        if (held.isDead) {
          throw new Error("the app was stopped");
        }
        if (held.left !== null) {
          held.left -= 1;
        }
        return work(...input);
      },
  };
});

vi.mock("node:fs/promises", async (original) => {
  const real = await original<typeof import("node:fs/promises")>();
  return {
    ...real,
    link: cut(real.link),
    rename: cut(real.rename),
    rm: cut(real.rm),
    rmdir: cut(real.rmdir),
    utimes: cut(real.utimes),
  };
});

type Action =
  | { do: "wait"; days: number }
  | { do: "continue" }
  | { do: "remove-main" }
  | { do: "remove-side" }
  | { do: "write-side" }
  | { do: "bring-back" }
  | { do: "resume" }
  | { do: "damage"; isOn: boolean }
  | { do: "reach"; isOn: boolean }
  | { do: "agent-files"; isOn: boolean };

interface Step {
  action: Action;
  stopsAfter: number | null;
}

const ACTION: fc.Arbitrary<Action> = fc.oneof(
  { weight: 5, arbitrary: fc.constant<Action>({ do: "wait", days: 7.1 }) },
  { weight: 1, arbitrary: fc.constant<Action>({ do: "wait", days: 0 }) },
  {
    weight: 5,
    arbitrary: fc.constantFrom<Action>(
      { do: "continue" },
      { do: "remove-main" },
      { do: "remove-side" },
      { do: "write-side" },
      { do: "bring-back" },
      { do: "resume" },
    ),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      do: fc.constantFrom("damage" as const, "reach" as const),
      isOn: fc.boolean(),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      do: fc.constant("agent-files" as const),
      isOn: fc.boolean(),
    }),
  },
);

const STEP: fc.Arbitrary<Step> = fc.record({
  action: ACTION,
  stopsAfter: fc.option(fc.nat({ max: 14 }), { freq: 2 }),
});

const WEEK: Action = { do: "wait", days: 7.1 };

function uncut(...actions: Action[]): [Step[]] {
  return [actions.map((action) => ({ action, stopsAfter: null }))];
}

const FOUND_BEFORE: [Step[]][] = [
  [
    [
      { action: { do: "continue" }, stopsAfter: null },
      { action: WEEK, stopsAfter: 2 },
      { action: { do: "remove-main" }, stopsAfter: null },
      { action: { do: "wait", days: 0 }, stopsAfter: null },
    ],
  ],
  uncut({ do: "remove-main" }, { do: "continue" }, WEEK),
  uncut(
    WEEK,
    { do: "agent-files", isOn: true },
    { do: "remove-main" },
    { do: "continue" },
    WEEK,
  ),
];

class MovedFiles {
  public readonly written = new Set<string>();
  public readonly seen = new Set<string>();
  private readonly removedByAgent = new Set<string>();
  private readonly sides = new Set([OUTPUT]);
  private mend: (() => void) | null = null;
  private lines = 0;

  public constructor(
    public readonly bed: StorageMoveBed,
    private readonly directory: string,
  ) {}

  public async run({ action, stopsAfter }: Step): Promise<void> {
    disk.left = stopsAfter;
    await this.act(action).catch(() => null);
    const isStopped = disk.isDead;
    disk.left = null;
    disk.isDead = false;
    if (isStopped) {
      this.seen.add("stopped");
      await this.bed.module.get(StorageMovingService).onApplicationBootstrap();
    }
    const state = (await this.bed.row())?.state;
    if (state !== undefined) {
      this.seen.add(state);
    }
  }

  public async settle(): Promise<void> {
    await this.act({ do: "damage", isOn: false });
    await this.act({ do: "reach", isOn: true });
    await this.bed.bringBack();
  }

  public async lost(): Promise<string[]> {
    const held = await this.everywhere(() => true);
    const onServer = this.onServer();
    return [...this.written].filter(
      (text) =>
        !held.includes(text) &&
        !(this.removedByAgent.has(text) && onServer.includes(text)),
    );
  }

  public async close(): Promise<void> {
    await this.bed.side.close();
    await rm(this.directory, { recursive: true, force: true });
  }

  public async begin(): Promise<void> {
    const { side } = this.bed;
    await side.converse(WHOLE);
    await side.write(SIDE, OUTPUT);
    this.written.add(WHOLE).add(OUTPUT);
    await side.kept();
    await this.bed.archive();
    const { repository } = this.bed;
    const save = repository.save.bind(repository);
    const saveDurably = repository.saveDurably.bind(repository);
    vi.spyOn(repository, "save").mockImplementation(this.unlessDead(save));
    vi.spyOn(repository, "saveDurably").mockImplementation(
      this.unlessDead(saveDurably),
    );
    await this.bed.moveAfter(0);
  }

  private unlessDead<Input extends unknown[]>(
    work: (...input: Input) => Promise<void>,
  ): (...input: Input) => Promise<void> {
    return (...input) =>
      disk.isDead ? Promise.reject(new Error(STOPPED)) : work(...input);
  }

  private async act(action: Action): Promise<void> {
    const { bed } = this;
    switch (action.do) {
      case "wait":
        await this.follow();
        return bed.pass({ days: action.days });
      case "continue":
        return this.continue();
      case "remove-main":
        return this.forget(bed.side.file);
      case "remove-side":
        return this.forget(bed.side.pathOf(SIDE));
      case "write-side":
        return this.writeSide();
      case "bring-back":
        await bed.bringBack();
        return;
      case "resume":
        return bed.goesOn();
      case "damage":
        this.mend?.();
        this.mend = action.isOn
          ? bed.changeWhatIsRead(() => Buffer.from("damaged"))
          : null;
        return;
      case "reach":
        return action.isOn
          ? bed.backInReach()
          : bed.side.uploads.script({ answers: "unreachable" });
      case "agent-files":
        await bed.choose({
          type: "device",
          settings: { removeAgentFiles: action.isOn },
        });
        return bed.pass({ days: 0 });
      default:
        return action satisfies never;
    }
  }

  private async continue(): Promise<void> {
    this.lines += 1;
    const line = `{"type":"user","text":"later ${String(this.lines)}"}\n`;
    const { file } = this.bed.side;
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, line, { flag: "a" });
    this.written.add(line);
    await this.follow();
  }

  private async writeSide(): Promise<void> {
    if (await this.isThere(this.bed.side.pathOf(SIDE))) {
      return;
    }
    if ((await this.bed.row())?.state !== "moved") {
      this.sides.forEach((text) => this.written.delete(text));
    }
    this.lines += 1;
    const text = `another output ${String(this.lines)}\n`;
    await this.bed.side.write(SIDE, text);
    this.sides.add(text);
    this.written.add(text);
  }

  private async follow(): Promise<void> {
    const { side } = this.bed;
    if (await this.isThere(side.file)) {
      side.uploads.files.write(side.file, await readFile(side.file));
    }
  }

  private async isThere(file: string): Promise<boolean> {
    const names = await readdir(dirname(file)).catch((): string[] => []);
    return names.includes(basename(file));
  }

  private async forget(file: string): Promise<void> {
    const unfinished = await this.unfinishedCopies();
    const elsewhere = await this.everywhere(
      (path) =>
        path !== file && !unfinished.some((copy) => path.includes(copy)),
    );
    const onServer = this.onServer();
    const isMoved = (await this.bed.row())?.state === "moved";
    await rm(file, { force: true });
    for (const text of this.written) {
      if (elsewhere.includes(text)) {
        continue;
      }
      if (!onServer.includes(text)) {
        this.written.delete(text);
      } else if (!isMoved) {
        this.removedByAgent.add(text);
      }
    }
  }

  private async unfinishedCopies(): Promise<string[]> {
    const { kept, store } = this.bed;
    const whole = await store.keptWhole(
      SIDE_SESSION,
      this.bed.side.conversationId,
    );
    const names = await readdir(kept).catch((): string[] => []);
    return names.filter((name) => name !== whole?.copy && !name.includes("."));
  }

  private onServer(): string {
    return this.bed.side.uploads.api.conversations
      .heldRaw()
      .map((raw) => Buffer.from(raw).toString("utf8"))
      .join("\n");
  }

  private everywhere(counts: (path: string) => boolean): Promise<string> {
    return vi.waitFor(() => this.textsNow(counts), { timeout: 5000 });
  }

  private async textsNow(counts: (path: string) => boolean): Promise<string> {
    const entries = await readdir(this.directory, {
      recursive: true,
      withFileTypes: true,
    });
    const texts = await Promise.all(
      entries
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name))
        .filter(counts)
        .map(async (path) => {
          const bytes = await readFile(path);
          return (
            path.endsWith(".gz") ? await promisify(gunzip)(bytes) : bytes
          ).toString("utf8");
        }),
    );
    return texts.join("\n");
  }
}

async function openFiles(): Promise<MovedFiles> {
  disk.left = null;
  disk.isDead = false;
  const directory = await realpath(
    await mkdtemp(join(tmpdir(), "verdikt-move-files-")),
  );
  const files = new MovedFiles(await bootStorageMoves(directory), directory);
  await files.begin();
  return files;
}

describe("the files of a session that moves, on a real disk", () => {
  it(
    "are all on this device again in the end, whatever stopped, changed or was damaged on the way",
    async () => {
      const seen = new Set<string>();
      await fc.assert(
        fc.asyncProperty(
          fc.array(STEP, { minLength: 1, maxLength: 9 }),
          async (steps) => {
            const files = await openFiles();
            try {
              for (const step of steps) {
                await files.run(step);
              }
              await files.settle();
              expect(await files.lost()).toEqual([]);
            } finally {
              files.seen.forEach((state) => seen.add(state));
              await files.close();
            }
          },
        ),
        { numRuns: RUNS, examples: FOUND_BEFORE },
      );
      expect([...seen]).toEqual(
        expect.arrayContaining(["moved", "stopped", "waiting"]),
      );
    },
    TIMEOUT_MS,
  );
});
