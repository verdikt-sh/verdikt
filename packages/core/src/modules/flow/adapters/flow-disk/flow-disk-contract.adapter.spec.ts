import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  FAKE_HOME,
  FakeFlowDiskAdapter,
  type FlowText,
} from "@repo/core/modules/flow/adapters/flow-disk/fake-flow-disk.adapter";
import type { FlowDiskPort } from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import { FsFlowDiskAdapter } from "@repo/core/modules/flow/adapters/flow-disk/fs-flow-disk.adapter";
import { FlowNameTakenException } from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

interface Disk {
  port: FlowDiskPort;
  root: string;
  home: string;
  write: (flowsFolder: string, files: readonly FlowText[]) => Promise<void>;
  text: (flowsFolder: string, name: string) => Promise<string | null>;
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
      for (const { name, text } of files) {
        await writeFile(join(flowsFolder, `${name}.yaml`), text);
      }
    },
    text: (flowsFolder, name) =>
      readFile(join(flowsFolder, `${name}.yaml`), "utf8").catch(() => null),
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
    text: (flowsFolder, name) =>
      Promise.resolve(port.textOf(flowsFolder, name)),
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

const COMMENTED = [
  "# How we ship",
  "description: Draft # shown in the list",
  "model: opus",
  "steps:",
  "  # first, look around",
  "  - skill: research",
  "  - skill: implement",
  "",
].join("\n");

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
        problem: null,
        definition: {
          description: "From research to a reviewed change",
          model: "opus",
          effort: null,
          permissions: "auto",
          steps: [
            {
              kind: "skill",
              skill: "research",
              transition: "goes-on",
              model: null,
              effort: "high",
            },
            {
              kind: "skill",
              skill: "implement",
              transition: "waits",
              model: null,
              effort: null,
            },
            { kind: "unknown", type: "bash" },
          ],
        },
      },
    ]);
  });

  it("reports a flow whose YAML is not valid instead of failing", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [{ name: "broken", text: "steps: [\n  - skill" }]);

    await expect(disk.port.files(flows)).resolves.toEqual([
      { name: "broken", definition: null, problem: "The YAML is not valid." },
    ]);
  });

  it("reports a flow that does not follow the shape, with where", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [
      {
        name: "odd",
        text: "steps:\n  - skill: research\n    then: later\n",
      },
    ]);

    const [file] = await disk.port.files(flows);

    expect(file?.definition).toBeNull();
    expect(file?.problem).toMatch(/^The flow is not valid at steps\.0\.then:/u);
  });

  it("reads an empty file as a flow with no step", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [{ name: "empty", text: "" }]);

    await expect(disk.port.files(flows)).resolves.toEqual([
      {
        name: "empty",
        problem: null,
        definition: {
          description: null,
          model: null,
          effort: null,
          permissions: null,
          steps: [],
        },
      },
    ]);
  });
  it("writes an edit to a flow and keeps its comments and the order of its keys", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [{ name: "commented", text: COMMENTED }]);
    const file = { folder: flows, name: "commented" };

    await disk.port.write(file, { kind: "describe", description: "Ship it" });
    await disk.port.write(file, {
      kind: "setTransition",
      index: 0,
      transition: "goes-on",
    });
    await disk.port.write(file, { kind: "addStep", skill: "review" });

    await expect(disk.text(flows, "commented")).resolves.toBe(
      [
        "# How we ship",
        "description: Ship it # shown in the list",
        "model: opus",
        "steps:",
        "  # first, look around",
        "  - skill: research",
        "    then: goes-on",
        "  - skill: implement",
        "  - skill: review",
        "",
      ].join("\n"),
    );
  });

  it("writes the defaults, a step's own settings and a removed step", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [{ name: "commented", text: COMMENTED }]);
    const file = { folder: flows, name: "commented" };

    await disk.port.write(file, {
      kind: "setDefaults",
      defaults: { model: null, effort: "high", permissions: "default" },
    });
    await disk.port.write(file, {
      kind: "setStep",
      index: 1,
      model: "sonnet",
      effort: "low",
    });
    await disk.port.write(file, { kind: "removeStep", index: 0 });
    await disk.port.write(file, { kind: "describe", description: null });

    const [read] = await disk.port.files(flows);
    expect(read?.definition).toEqual({
      description: null,
      model: null,
      effort: "high",
      permissions: "default",
      steps: [
        {
          kind: "skill",
          skill: "implement",
          transition: "waits",
          model: "sonnet",
          effort: "low",
        },
      ],
    });
  });

  it("writes a step's settings back to inherited by removing them", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [
      { name: "own", text: "steps:\n  - skill: research\n    model: opus\n" },
    ]);

    await disk.port.write(
      { folder: flows, name: "own" },
      { kind: "setStep", index: 0, model: null, effort: null },
    );

    await expect(disk.text(flows, "own")).resolves.toBe(
      "steps:\n  - skill: research\n",
    );
  });

  it("adds the first step to a flow with none", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [{ name: "empty", text: "" }]);

    await disk.port.write(
      { folder: flows, name: "empty" },
      { kind: "addStep", skill: "research" },
    );

    const [read] = await disk.port.files(flows);
    expect(read?.definition?.steps).toEqual([
      {
        kind: "skill",
        skill: "research",
        transition: "waits",
        model: null,
        effort: null,
      },
    ]);
  });

  it("renames a flow by moving its file", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [{ name: "commented", text: COMMENTED }]);

    await disk.port.rename({ folder: flows, name: "commented" }, "ship");

    await expect(disk.text(flows, "ship")).resolves.toBe(COMMENTED);
    await expect(disk.text(flows, "commented")).resolves.toBeNull();
  });

  it("refuses to rename a flow to a name another flow of its folder has", async () => {
    const flows = join(disk.root, "flows");
    await disk.write(flows, [
      { name: "commented", text: COMMENTED },
      { name: "ship", text: "" },
    ]);

    await expect(
      disk.port.rename({ folder: flows, name: "commented" }, "ship"),
    ).rejects.toThrow(FlowNameTakenException);
    await expect(disk.text(flows, "commented")).resolves.toBe(COMMENTED);
    await expect(disk.text(flows, "ship")).resolves.toBe("");
  });

  it("creates new-flow, then new-flow-2, in a folder it makes if needed", async () => {
    const flows = join(disk.root, "made", "flows");

    await expect(disk.port.create(flows)).resolves.toBe("new-flow");
    await expect(disk.port.create(flows)).resolves.toBe("new-flow-2");

    const read = await disk.port.files(flows);
    expect(
      read
        .map(({ name, problem, definition }) => ({
          name,
          problem,
          steps: definition?.steps,
        }))
        .toSorted((a, b) => a.name.localeCompare(b.name, "en")),
    ).toEqual([
      { name: "new-flow", problem: null, steps: [] },
      { name: "new-flow-2", problem: null, steps: [] },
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

  it("reads only the .yaml files of the folder", async () => {
    await mkdir(root, { recursive: true });
    await writeFile(join(root, "notes.md"), "Not a flow.\n");
    await writeFile(join(root, "ship.yml"), "steps: []\n");
    await writeFile(join(root, "ship.yaml"), "steps: []\n");

    const files = await port.files(root);

    expect(files.map((file) => file.name)).toEqual(["ship"]);
    expect(logger.entries).toEqual([]);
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
