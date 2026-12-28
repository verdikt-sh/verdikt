import {
  mkdtemp,
  readFile,
  realpath,
  rm,
  stat,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  AGENT_COMMAND_PATH,
  AGENT_COMMAND_SCRIPT_PATH,
  AGENT_PLUGIN_MANIFEST,
  SESSION_COMMAND_PATH,
} from "@repo/core/modules/session/adapters/agent-plugin/agent-plugin.constants";
import type { AgentPluginPort } from "@repo/core/modules/session/adapters/agent-plugin/agent-plugin.port";
import {
  FakeAgentPluginAdapter,
  type FakeAgentPluginFolder,
} from "@repo/core/modules/session/adapters/agent-plugin/fake-agent-plugin.adapter";
import { FileAgentPluginAdapter } from "@repo/core/modules/session/adapters/agent-plugin/file-agent-plugin.adapter";
import { afterEach, describe, expect, it } from "vitest";

const EXECUTABLE = "/Applications/Verdikt.app/Contents/MacOS/Verdikt";
const CLIENT = "/Applications/Verdikt.app/cli/verdikt.cjs";
const FILES = [
  AGENT_PLUGIN_MANIFEST,
  AGENT_COMMAND_PATH,
  AGENT_COMMAND_SCRIPT_PATH,
  SESSION_COMMAND_PATH,
];
const LONG_AGO = new Date("2001-01-01T00:00:00.000Z");

interface PluginPlace {
  folder: string;
  open: (executable: string | null) => AgentPluginPort;
  read: (path: string) => Promise<string | null>;
  change: (path: string, content: string) => Promise<void>;
  forgetWrites: () => Promise<void>;
  written: () => Promise<string[]>;
  close: () => Promise<void>;
}

async function realPlace(): Promise<PluginPlace> {
  const root = await realpath(
    await mkdtemp(join(tmpdir(), "verdikt-agent-plugin-")),
  );
  const folder = join(root, "agent-plugin");
  const read = async (path: string): Promise<string | null> => {
    try {
      return await readFile(join(folder, path), "utf8");
    } catch {
      return null;
    }
  };
  return {
    folder,
    open: (executable) =>
      new FileAgentPluginAdapter({ folder, executable, client: CLIENT }),
    read,
    change: (path, content) => writeFile(join(folder, path), content),
    forgetWrites: async () => {
      for (const path of FILES) {
        await utimes(join(folder, path), LONG_AGO, LONG_AGO);
      }
    },
    written: async () => {
      const touched: string[] = [];
      for (const path of FILES) {
        const { mtimeMs } = await stat(join(folder, path)).catch(() => ({
          mtimeMs: null,
        }));
        if (mtimeMs !== null && mtimeMs !== LONG_AGO.getTime()) {
          touched.push(path);
        }
      }
      return touched;
    },
    close: () => rm(root, { recursive: true, force: true }),
  };
}

function fakePlace(): Promise<PluginPlace> {
  const folder = "/data/agent-plugin";
  const kept: FakeAgentPluginFolder = { files: new Map(), written: new Set() };
  return Promise.resolve({
    folder,
    open: (executable) =>
      new FakeAgentPluginAdapter({
        folder,
        executable,
        client: CLIENT,
        kept,
      }),
    read: (path) => Promise.resolve(kept.files.get(path) ?? null),
    change: (path, content) => {
      kept.files.set(path, content);
      return Promise.resolve();
    },
    forgetWrites: () => {
      kept.written.clear();
      return Promise.resolve();
    },
    written: () =>
      Promise.resolve(FILES.filter((path) => kept.written.has(path))),
    close: () => Promise.resolve(),
  });
}

describe.each([
  { name: "FileAgentPluginAdapter", open: realPlace },
  { name: "FakeAgentPluginAdapter", open: fakePlace },
])("$name", ({ open }) => {
  let place: PluginPlace;

  afterEach(async () => {
    await place.close();
  });

  it("writes the plugin named verdikt with its command, and gives its folder and the command's absolute path", async () => {
    place = await open();

    await expect(place.open(EXECUTABLE).ensure()).resolves.toEqual({
      folder: place.folder,
      command: `${place.folder}/${AGENT_COMMAND_PATH}`,
      commandFolder: `${place.folder}/bin`,
    });
    const manifest = await place.read(AGENT_PLUGIN_MANIFEST);
    expect(JSON.parse(manifest ?? "{}")).toMatchObject({ name: "verdikt" });
    expect(await place.read(AGENT_COMMAND_PATH)).toContain(`'${EXECUTABLE}'`);
    expect(await place.read(AGENT_COMMAND_SCRIPT_PATH)).toContain("/friction");
  });

  it("writes nothing more on a second ensure, nor on the next start of the host", async () => {
    place = await open();
    const plugin = place.open(EXECUTABLE);
    await plugin.ensure();
    await place.forgetWrites();

    await expect(plugin.ensure()).resolves.toMatchObject({
      folder: place.folder,
    });
    await expect(place.open(EXECUTABLE).ensure()).resolves.toMatchObject({
      folder: place.folder,
    });

    expect(await place.written()).toEqual([]);
  });

  it("rewrites on the next start only the file whose content differs", async () => {
    place = await open();
    await place.open(EXECUTABLE).ensure();
    await place.change(AGENT_COMMAND_SCRIPT_PATH, "stale");
    await place.forgetWrites();

    await place.open(EXECUTABLE).ensure();

    expect(await place.written()).toEqual([AGENT_COMMAND_SCRIPT_PATH]);
    expect(await place.read(AGENT_COMMAND_SCRIPT_PATH)).toContain("/friction");
  });

  it("rewrites the command when the app's executable moved", async () => {
    place = await open();
    await place.open(EXECUTABLE).ensure();
    await place.forgetWrites();

    await place.open("/opt/Verdikt/verdikt").ensure();

    expect(await place.written()).toEqual([
      AGENT_COMMAND_PATH,
      SESSION_COMMAND_PATH,
    ]);
    expect(await place.read(AGENT_COMMAND_PATH)).toContain(
      "'/opt/Verdikt/verdikt'",
    );
  });

  it("gives no plugin and writes nothing without an executable", async () => {
    place = await open();

    await expect(place.open(null).ensure()).resolves.toBeNull();

    expect(await place.read(AGENT_PLUGIN_MANIFEST)).toBeNull();
  });
});
