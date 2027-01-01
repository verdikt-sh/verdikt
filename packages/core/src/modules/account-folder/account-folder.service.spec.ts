import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  readlink,
  realpath,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import {
  type AccountFolderLayout,
  AccountFolderService,
} from "@repo/core/modules/account-folder/account-folder.service";
import { InMemoryAccountFolderAdapter } from "@repo/core/modules/account-folder/adapters/account-folder/in-memory-account-folder.adapter";
import { NodeAccountFolderAdapter } from "@repo/core/modules/account-folder/adapters/account-folder/node-account-folder.adapter";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { CLAUDE_FOLDER_LAYOUT } from "@repo/core/test-utils/claude-account-testing";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { afterEach, describe, expect, it, onTestFinished } from "vitest";

const ACCOUNT = "0193f5a0-7c1e-7a00-8000-0000000000a1";

const OWN_SETTINGS = JSON.stringify({
  numStartups: 4,
  oauthAccount: { emailAddress: "test@verdikt.invalid" },
  primaryApiKey: "invented",
  customApiKeyResponses: { approved: ["invented"] },
  theme: "dark",
});

interface Disk {
  folders: FoldersOfOwn;
  logger: FakeLoggerAdapter;
  root: string;
  home: string;
  ownFolder: string;
  refuseLinks(): Promise<void>;
  putOwnFile(name: string, text: string): Promise<void>;
  putOwnFolder(name: string): Promise<void>;
  putOwnSettings(text: string): Promise<void>;
  putAccountFile(name: string, text: string): Promise<void>;
  linkAccountFolderTo(target: string): Promise<void>;
  linkOf(path: string): Promise<string | null>;
  textOf(path: string): Promise<string | null>;
  isFolder(path: string): Promise<boolean>;
  ownSnapshot(): Promise<string>;
  close(): Promise<void>;
}

interface FoldersOfOwn {
  prepare(accountId: string): Promise<string>;
  linked(accountId: string): Promise<string | null>;
  placeOf: AccountFolderService["placeOf"];
  conversationsOf: AccountFolderService["conversationsOf"];
  remove: AccountFolderService["remove"];
}

function servicesOn(
  port: NodeAccountFolderAdapter | InMemoryAccountFolderAdapter,
  home: string,
): { folders: FoldersOfOwn; logger: FakeLoggerAdapter } {
  const logger = new FakeLoggerAdapter();
  const folders = new AccountFolderService(
    port,
    CLAUDE_FOLDER_LAYOUT,
    new LoggingService(logger),
  );
  const own = {
    folder: join(home, ".claude"),
    userHome: home,
    seedFile: join(home, ".claude.json"),
  };
  return {
    folders: {
      prepare: (accountId) => folders.prepare(accountId, own),
      linked: (accountId) => folders.linked(accountId, own),
      placeOf: (accountId) => folders.placeOf(accountId),
      conversationsOf: (accountId) => folders.conversationsOf(accountId),
      remove: (accountId) => folders.remove(accountId),
    },
    logger,
  };
}

async function snapshot(folder: string): Promise<string[]> {
  const names = await readdir(folder, { recursive: true });
  const lines = await Promise.all(
    names.map(async (name) => {
      const found = await lstat(join(folder, name));
      return `${name}:${found.mtimeMs}:${found.size}`;
    }),
  );
  return lines.toSorted();
}

async function onDisk(): Promise<Disk> {
  const base = await mkdtemp(join(tmpdir(), "verdikt accounts "));
  const root = join(base, "app data", "claude-accounts");
  const home = join(base, "home");
  const ownFolder = join(home, ".claude");
  await mkdir(ownFolder, { recursive: true });
  return {
    ...servicesOn(new NodeAccountFolderAdapter({ root }), home),
    root,
    home,
    ownFolder,
    refuseLinks: async () => {
      await mkdir(join(root, ACCOUNT), { recursive: true });
      await chmod(join(root, ACCOUNT), 0o500);
    },
    putOwnFile: (name, text) => writeFile(join(ownFolder, name), text),
    putOwnFolder: async (name) => {
      await mkdir(join(ownFolder, name), { recursive: true });
      await writeFile(join(ownFolder, name, "inside.md"), "inside");
    },
    putOwnSettings: (text) => writeFile(join(home, ".claude.json"), text),
    putAccountFile: async (name, text) => {
      await mkdir(dirname(join(root, ACCOUNT, name)), { recursive: true });
      await writeFile(join(root, ACCOUNT, name), text);
    },
    linkAccountFolderTo: async (target) => {
      await mkdir(root, { recursive: true });
      await symlink(target, join(root, ACCOUNT));
    },
    linkOf: (path) => readlink(path).catch(() => null),
    textOf: async (path) => {
      try {
        return (await stat(path)).isFile()
          ? await readFile(path, "utf8")
          : null;
      } catch {
        return null;
      }
    },
    isFolder: async (path) =>
      (await lstat(path).catch(() => null))?.isDirectory() ?? false,
    ownSnapshot: async () =>
      JSON.stringify([
        ...(await snapshot(ownFolder)),
        await readFile(join(home, ".claude.json"), "utf8").catch(() => ""),
      ]),
    close: async () => {
      await chmod(join(root, ACCOUNT), 0o700).catch(() => null);
      await rm(base, { recursive: true, force: true });
    },
  };
}

function inMemory(): Promise<Disk> {
  const root = "/app data/claude-accounts";
  const home = "/home/test";
  const ownFolder = join(home, ".claude");
  const port = new InMemoryAccountFolderAdapter({ root });
  port.putFolder(ownFolder);
  return Promise.resolve({
    ...servicesOn(port, home),
    root,
    home,
    ownFolder,
    refuseLinks: () => {
      port.putFolder(join(root, ACCOUNT));
      port.refuseLinksIn(join(root, ACCOUNT));
      return Promise.resolve();
    },
    putOwnFile: (name, text) => {
      port.putFile(join(ownFolder, name), text);
      return Promise.resolve();
    },
    putOwnFolder: (name) => {
      port.putFolder(join(ownFolder, name));
      port.putFile(join(ownFolder, name, "inside.md"), "inside");
      return Promise.resolve();
    },
    putOwnSettings: (text) => {
      port.putFile(join(home, ".claude.json"), text);
      return Promise.resolve();
    },
    putAccountFile: (name, text) => {
      port.putFolder(join(root, ACCOUNT));
      port.putFile(join(root, ACCOUNT, name), text);
      return Promise.resolve();
    },
    linkAccountFolderTo: (target) => {
      port.putLink(join(root, ACCOUNT), target);
      return Promise.resolve();
    },
    linkOf: (path) => Promise.resolve(port.linkOf(path)),
    textOf: (path) => Promise.resolve(port.textOf(path)),
    isFolder: (path) => Promise.resolve(port.isFolder(path)),
    ownSnapshot: () =>
      Promise.resolve(
        JSON.stringify(
          port.pathsUnder(home).map((path) => [path, port.textOf(path)]),
        ),
      ),
    close: () => Promise.resolve(),
  });
}

const ADAPTERS = [
  { name: "on disk", create: onDisk },
  { name: "in memory", create: inMemory },
];

describe.each(ADAPTERS)("AccountFolderService $name", ({ create }) => {
  const opened: Disk[] = [];

  async function open(): Promise<Disk> {
    const disk = await create();
    opened.push(disk);
    return disk;
  }

  afterEach(async () => {
    await Promise.all(opened.splice(0).map((disk) => disk.close()));
  });

  it("makes the account folder from the id under the root, spelled as given", async () => {
    const disk = await open();

    const folder = await disk.folders.prepare(ACCOUNT);

    expect(folder).toBe(join(disk.root, ACCOUNT));
    await expect(disk.folders.placeOf(ACCOUNT)).resolves.toStrictEqual({
      kind: "usable",
      folder,
    });
  });

  it("links each shared item Claude Code's own folder holds, none it lacks, and never the conversations", async () => {
    const disk = await open();
    await disk.putOwnFile("settings.json", "{}");
    await disk.putOwnFolder("skills");
    await disk.putOwnFolder("projects");
    await disk.putOwnFile("history.jsonl", "");
    await disk.putOwnFile("notes.txt", "not shared");

    const folder = await disk.folders.prepare(ACCOUNT);

    expect({
      settings: await disk.linkOf(join(folder, "settings.json")),
      skills: await disk.linkOf(join(folder, "skills")),
      projects: await disk.linkOf(join(folder, "projects")),
      history: await disk.linkOf(join(folder, "history.jsonl")),
      agents: await disk.linkOf(join(folder, "agents")),
      notes: await disk.linkOf(join(folder, "notes.txt")),
    }).toStrictEqual({
      settings: join(disk.ownFolder, "settings.json"),
      skills: join(disk.ownFolder, "skills"),
      projects: disk.folders.conversationsOf(ACCOUNT).folder,
      history: null,
      agents: null,
      notes: null,
    });
  });

  it("keeps the conversations of the account when its folder is removed", async () => {
    const disk = await open();
    await disk.folders.prepare(ACCOUNT);
    const { folder } = disk.folders.conversationsOf(ACCOUNT);
    expect(dirname(dirname(folder))).toBe(dirname(disk.root));

    await disk.folders.remove(ACCOUNT);

    expect(await disk.isFolder(folder)).toBe(true);
    expect(await disk.isFolder(join(disk.ownFolder, "projects"))).toBe(false);
  });

  it("seeds the account's .claude.json from Claude Code's own, without its sign-in", async () => {
    const disk = await open();
    await disk.putOwnSettings(OWN_SETTINGS);

    const folder = await disk.folders.prepare(ACCOUNT);

    const seeded = await disk.textOf(join(folder, ".claude.json"));
    expect(JSON.parse(seeded ?? "null")).toStrictEqual({
      numStartups: 4,
      theme: "dark",
    });
  });

  it("seeds no .claude.json when Claude Code's own is not a JSON object", async () => {
    for (const own of ["not json", "[1]", "null"]) {
      const disk = await open();
      await disk.putOwnSettings(own);

      const folder = await disk.folders.prepare(ACCOUNT);

      expect(await disk.textOf(join(folder, ".claude.json"))).toBeNull();
    }
  });

  it("writes nothing under Claude Code's own folder", async () => {
    const disk = await open();
    await disk.putOwnFile("settings.json", "{}");
    await disk.putOwnFolder("skills");
    await disk.putOwnFolder("projects");
    await disk.putOwnSettings(OWN_SETTINGS);
    const before = await disk.ownSnapshot();

    await disk.folders.prepare(ACCOUNT);
    await disk.folders.linked(ACCOUNT);

    expect(await disk.ownSnapshot()).toBe(before);
  });

  it("leaves alone a shared item the account folder already holds for real, and warns", async () => {
    const disk = await open();
    await disk.putOwnFile("settings.json", "{}");
    await disk.putOwnFile("CLAUDE.md", "own");
    await disk.putAccountFile("CLAUDE.md", "the account's own");

    const folder = await disk.folders.prepare(ACCOUNT);

    expect(await disk.textOf(join(folder, "CLAUDE.md"))).toBe(
      "the account's own",
    );
    expect(await disk.linkOf(join(folder, "settings.json"))).toBe(
      join(disk.ownFolder, "settings.json"),
    );
    expect(
      disk.logger.entries.filter((entry) => entry.level === "warn"),
    ).toStrictEqual([
      {
        level: "warn",
        message:
          "a shared item of an account folder is held for real, so it is not linked",
        fields: { provider: "claude", accountId: ACCOUNT, item: "CLAUDE.md" },
      },
    ]);
  });

  it("links a shared item that appeared in Claude Code's own folder since", async () => {
    const disk = await open();
    await disk.folders.prepare(ACCOUNT);
    await disk.putOwnFolder("themes");

    const folder = await disk.folders.linked(ACCOUNT);

    expect(folder).toBe(join(disk.root, ACCOUNT));
    expect(await disk.linkOf(join(disk.root, ACCOUNT, "themes"))).toBe(
      join(disk.ownFolder, "themes"),
    );
  });

  it("warns of each shared item it could not link, without failing", async () => {
    const disk = await open();
    await disk.folders.prepare(ACCOUNT);
    await disk.putOwnFile("settings.json", "{}");
    await disk.putOwnFolder("skills");
    await disk.refuseLinks();

    const folder = await disk.folders.prepare(ACCOUNT);

    expect(await disk.linkOf(join(folder, "settings.json"))).toBeNull();
    expect(
      disk.logger.entries
        .filter((entry) => entry.level === "warn")
        .map(({ message, fields }) => [message, fields.item]),
    ).toStrictEqual(
      ["settings.json", "skills"].map((item) => [
        "a shared item of an account folder could not be shared",
        item,
      ]),
    );
  });

  it("tells an account folder that was never made, and links nothing into it", async () => {
    const disk = await open();

    await expect(disk.folders.placeOf(ACCOUNT)).resolves.toStrictEqual({
      kind: "missing",
      folder: join(disk.root, ACCOUNT),
    });
    await expect(disk.folders.linked(ACCOUNT)).resolves.toBeNull();
  });

  it("refuses an account folder that is itself a link, and links nothing through it", async () => {
    const disk = await open();
    await disk.putOwnFolder("skills");
    await disk.linkAccountFolderTo(disk.ownFolder);
    const before = await disk.ownSnapshot();

    await expect(disk.folders.placeOf(ACCOUNT)).resolves.toStrictEqual({
      kind: "refused",
    });
    await expect(disk.folders.linked(ACCOUNT)).resolves.toBeNull();
    await expect(disk.folders.prepare(ACCOUNT)).rejects.toThrow(
      "not an account folder",
    );
    expect(await disk.ownSnapshot()).toBe(before);
  });

  async function withEveryKindOfItem(disk: Disk): Promise<void> {
    await disk.putOwnFile("settings.json", "{}");
    await disk.putOwnFile("CLAUDE.md", "own");
    await disk.putOwnFolder("skills");
    await disk.putOwnFolder("projects");
    await disk.putOwnFolder("plugins");
    await disk.putOwnSettings(OWN_SETTINGS);
    await disk.folders.prepare(ACCOUNT);
    await disk.putAccountFile("backups/.claude.json.backup", "{}");
    await disk.putAccountFile("statsig/nested/cache.json", "{}");
  }

  it("removes the account folder, deleting its links without following them", async () => {
    const disk = await open();
    await withEveryKindOfItem(disk);
    const before = await disk.ownSnapshot();

    await disk.folders.remove(ACCOUNT);

    await expect(disk.folders.placeOf(ACCOUNT)).resolves.toStrictEqual({
      kind: "missing",
      folder: join(disk.root, ACCOUNT),
    });
    expect(await disk.ownSnapshot()).toBe(before);
    expect({
      settings: await disk.textOf(join(disk.ownFolder, "settings.json")),
      claudeMd: await disk.textOf(join(disk.ownFolder, "CLAUDE.md")),
      skill: await disk.textOf(join(disk.ownFolder, "skills", "inside.md")),
      project: await disk.textOf(join(disk.ownFolder, "projects", "inside.md")),
    }).toStrictEqual({
      settings: "{}",
      claudeMd: "own",
      skill: "inside",
      project: "inside",
    });
  });

  it.each(["..", "../../home", "nested/id", "", "."])(
    "refuses a folder that is not an account folder of the root (%j), deleting nothing",
    async (accountId) => {
      const disk = await open();
      await withEveryKindOfItem(disk);
      const before = await disk.ownSnapshot();

      await expect(disk.folders.placeOf(accountId)).resolves.toStrictEqual({
        kind: "refused",
      });
      await expect(disk.folders.remove(accountId)).rejects.toThrow(
        "not an account folder",
      );

      expect((await disk.folders.placeOf(ACCOUNT)).kind).toBe("usable");
      expect(await disk.ownSnapshot()).toBe(before);
    },
  );

  it("refuses to remove an account folder that is itself a link, deleting nothing", async () => {
    const disk = await open();
    await disk.putOwnFile("settings.json", "{}");
    await disk.putOwnFolder("skills");
    await disk.linkAccountFolderTo(disk.ownFolder);
    const before = await disk.ownSnapshot();

    await expect(disk.folders.remove(ACCOUNT)).rejects.toThrow(
      "not an account folder",
    );

    expect(await disk.linkOf(join(disk.root, ACCOUNT))).toBe(disk.ownFolder);
    expect(await disk.ownSnapshot()).toBe(before);
  });

  it("removes nothing, and does not fail, when the account folder is missing", async () => {
    const disk = await open();

    await expect(disk.folders.remove(ACCOUNT)).resolves.toBeUndefined();
  });
});

describe("AccountFolderService for an agent that refuses links", () => {
  const LAYOUT: AccountFolderLayout = {
    provider: "claude",
    accounts: "claude-accounts",
    conversations: "claude-conversations",
    kept: [{ seen: "projects", kept: "" }],
    links: [],
    copies: ["settings"],
    written: [
      {
        name: "answers",
        ownFolder: "hooks",
        textOf: ({ own, here, ownFolder }) =>
          [here, own, ownFolder].filter((one) => one !== null).join("|"),
      },
    ],
    seed: null,
  };

  async function openCopies() {
    const base = await realpath(await mkdtemp(join(tmpdir(), "verdikt ")));
    onTestFinished(() => rm(base, { recursive: true, force: true }));
    const own = join(base, "own");
    await mkdir(own);
    const logger = new FakeLoggerAdapter();
    const folders = new AccountFolderService(
      new NodeAccountFolderAdapter({ root: join(base, "claude-accounts") }),
      LAYOUT,
      new LoggingService(logger),
    );
    return {
      base,
      own,
      logger,
      folder: join(base, "claude-accounts", ACCOUNT),
      prepare: () =>
        folders.prepare(ACCOUNT, {
          folder: own,
          userHome: base,
          seedFile: null,
        }),
    };
  }

  it("copies an item again only once the user changed theirs, and empties the copy once they delete it", async () => {
    const { own, folder, prepare } = await openCopies();
    const copy = (): Promise<string> =>
      readFile(join(folder, "settings"), "utf8");
    await writeFile(join(own, "settings"), "one");
    await prepare();
    await expect(copy()).resolves.toBe("one");

    await writeFile(join(folder, "settings"), "changed on the account");
    await prepare();
    await expect(copy()).resolves.toBe("changed on the account");

    await writeFile(join(own, "settings"), "two");
    await prepare();
    await expect(copy()).resolves.toBe("two");

    await rm(join(own, "settings"));
    await prepare();
    await expect(copy()).resolves.toBe("");
  });

  it("names the user's own folder by its real path, through a link", async () => {
    const { base, own, folder, prepare } = await openCopies();
    const real = join(base, "dotfiles");
    await mkdir(real);
    await symlink(real, join(own, "hooks"));

    await prepare();

    await expect(readFile(join(folder, "answers"), "utf8")).resolves.toBe(real);
  });

  it("writes over nothing it cannot read, and warns", async () => {
    const { own, folder, logger, prepare } = await openCopies();
    await mkdir(join(folder, "answers"), { recursive: true });
    await writeFile(join(own, "answers"), "yes");

    await prepare();

    expect((await stat(join(folder, "answers"))).isDirectory()).toBe(true);
    expect(logger.entries).toContainEqual(
      expect.objectContaining({
        level: "warn",
        fields: expect.objectContaining({ item: "answers" }),
      }),
    );
  });
});
