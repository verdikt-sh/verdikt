import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  FAKE_HOME,
  FakeFlowDiskAdapter,
  type FlowText,
} from "@repo/core/modules/flow/adapters/flow-disk/fake-flow-disk.adapter";
import type { FlowDiskPort } from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import { FsFlowDiskAdapter } from "@repo/core/modules/flow/adapters/flow-disk/fs-flow-disk.adapter";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

interface Disk {
  port: FlowDiskPort;
  root: string;
  home: string;
  write: (flowsFolder: string, files: readonly FlowText[]) => Promise<void>;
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
