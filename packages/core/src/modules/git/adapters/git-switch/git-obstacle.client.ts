import { lstat, readdir } from "node:fs/promises";
import { join, posix } from "node:path";

import { isNotThere } from "@repo/core/libs/fs/fs-errors";
import type { GitObstacle } from "@repo/core/modules/git/adapters/git-switch/git-switch.port";
import type {
  GitCommitRuns,
  WriteCall,
} from "@repo/core/modules/git/adapters/git/git-commit.client";
import { nestedIn } from "@repo/core/modules/git/adapters/git/git-commit.mapper";
import { nulList } from "@repo/core/modules/git/adapters/git/git-index.client";
import { LIST_MAX_BYTES } from "@repo/core/modules/git/adapters/git/git-nested.client";
import {
  pathsIn,
  succeeded,
  unreadError,
} from "@repo/core/modules/git/adapters/git/git-output.mapper";
import type {
  GitBetweenInput,
  GitChange,
  GitPathsInput,
  GitRepositoryInput,
} from "@repo/core/modules/git/adapters/git/git.port";
import type { RunOutput } from "@repo/core/modules/process/process.service";

export type DiskEntry = "file" | "folder" | "missing";

export interface GitObstacleRuns {
  runs: GitCommitRuns;
  write(repo: GitRepositoryInput, call: WriteCall): Promise<RunOutput>;
  changesBetween(input: GitBetweenInput): Promise<GitChange[] | null>;
  setAside(input: GitPathsInput): Promise<Set<string> | null>;
}

const ATTRIBUTE_FIELDS = 3;
const NO_FILTER: ReadonlySet<string> = new Set([
  "unspecified",
  "unset",
  "set",
  "",
]);

const decoder = new TextDecoder();

export async function entryAt(root: string, path: string): Promise<DiskEntry> {
  const segments = path.split("/");
  for (let depth = 1; depth <= segments.length; depth += 1) {
    try {
      const found = await lstat(join(root, ...segments.slice(0, depth)));
      if (depth === segments.length) {
        return found.isDirectory() ? "folder" : "file";
      }
      if (!found.isDirectory()) {
        return "missing";
      }
    } catch (error) {
      if (isNotThere(error)) {
        return "missing";
      }
      throw error;
    }
  }
  return "missing";
}

function foldersAbove(path: string): string[] {
  const above: string[] = [];
  for (let at = posix.dirname(path); at !== "."; at = posix.dirname(at)) {
    above.push(at);
  }
  return above;
}

async function filesUnder(root: string, folder: string): Promise<string[]> {
  const entries = await readdir(join(root, folder), {
    recursive: true,
    withFileTypes: true,
  });
  return entries
    .filter((entry) => !entry.isDirectory())
    .map((entry) =>
      join(entry.parentPath, entry.name).slice(join(root, "/").length),
    );
}

export class GitObstacleClient {
  public constructor(private readonly options: GitObstacleRuns) {}

  public async find(input: GitBetweenInput): Promise<GitObstacle | null> {
    const changes = await this.options.changesBetween(input);
    if (changes === null) {
      throw new Error("git could not compare what is there with the target");
    }
    const paths = changes.map(({ path }) => path);
    const found: [GitObstacle["kind"], () => Promise<string[]>][] = [
      ["nested", () => this.nested(input)],
      ["set-aside", () => this.setAside(input, paths)],
      ["filtered", () => this.filtered(input, paths)],
      ["in-the-way", () => this.inTheWay(input, changes)],
    ];
    for (const [kind, read] of found) {
      const stopped = await read();
      if (stopped.length > 0) {
        return { kind, paths: stopped.toSorted() };
      }
    }
    return null;
  }

  private async nested(input: GitBetweenInput): Promise<string[]> {
    const [from, to] = await Promise.all([
      this.nestedOf(input, input.from),
      this.nestedOf(input, input.to),
    ]);
    const moved = [...new Set([...from.keys(), ...to.keys()])].filter(
      (path) => from.get(path) !== to.get(path),
    );
    const changed: string[] = [];
    for (const path of from.keys()) {
      if (
        !moved.includes(path) &&
        (await entryAt(input.root, `${path}/.git`)) !== "missing" &&
        (await this.hasChanges({ ...input, root: join(input.root, path) }))
      ) {
        changed.push(path);
      }
    }
    return [...moved, ...changed];
  }

  private async nestedOf(
    { git, root }: GitRepositoryInput,
    commit: string,
  ): Promise<ReadonlyMap<string, string>> {
    const listed = await this.options.write(
      { git, root },
      { args: ["ls-tree", "-r", "-z", commit] },
    );
    if (!succeeded(listed)) {
      throw unreadError("git could not list the nested repositories", listed);
    }
    const nested = new Set(nestedIn(listed.output));
    return new Map(
      pathsIn(listed).flatMap((entry) => {
        const [facts = "", path = ""] = entry.split("\t");
        return nested.has(path) ? [[path, facts] as const] : [];
      }),
    );
  }

  private async hasChanges({ git, root }: GitRepositoryInput) {
    const invocation = {
      git,
      args: [
        "status",
        "--porcelain",
        "-z",
        "--ignore-submodules=none",
        "--untracked-files=all",
      ],
      cwd: root,
    };
    const ran = await this.options.runs.run(invocation, {
      maxBytes: LIST_MAX_BYTES,
      overrides: await this.options.runs.filters(invocation),
    });
    return !succeeded(ran) || ran.output.length > 0;
  }

  private async setAside(
    { git, root }: GitRepositoryInput,
    paths: readonly string[],
  ): Promise<string[]> {
    const found = await this.options.setAside({ git, root, paths });
    if (found === null) {
      throw new Error("git could not tell the files it looks away from");
    }
    return [...found];
  }

  private async filtered(
    { git, root }: GitRepositoryInput,
    paths: readonly string[],
  ): Promise<string[]> {
    if (paths.length === 0) {
      return [];
    }
    const args = ["check-attr", "-z", "--stdin", "filter"];
    const [ran, settings] = await Promise.all([
      this.options.write({ git, root }, { args, input: nulList(paths) }),
      this.options.runs.filters({ git, args, cwd: root }),
    ]);
    if (!succeeded(ran)) {
      throw unreadError("git could not tell the filters of the files", ran);
    }
    const fields = decoder.decode(ran.output).split("\0");
    const stopped: string[] = [];
    for (let at = 0; at + 2 < fields.length; at += ATTRIBUTE_FIELDS) {
      const [path = "", , filter = ""] = fields.slice(at, at + 3);
      if (
        !NO_FILTER.has(filter) &&
        settings.some((setting) => setting.startsWith(`filter.${filter}.`))
      ) {
        stopped.push(path);
      }
    }
    return stopped;
  }

  private async inTheWay(
    { root }: GitRepositoryInput,
    changes: readonly GitChange[],
  ): Promise<string[]> {
    const gone = new Set(
      changes
        .filter(({ change }) => change === "deleted")
        .map(({ path }) => path),
    );
    const goneInAnyCase = new Set(
      [...gone].map((path) => path.toLowerCase().normalize("NFC")),
    );
    const stopped: string[] = [];
    for (const { path, change } of changes) {
      if (
        change === "added" &&
        !goneInAnyCase.has(path.toLowerCase().normalize("NFC")) &&
        (await this.isTaken(root, { path, gone }))
      ) {
        stopped.push(path);
      }
    }
    return stopped;
  }

  private async isTaken(
    root: string,
    { path, gone }: { path: string; gone: ReadonlySet<string> },
  ): Promise<boolean> {
    const there = await entryAt(root, path);
    if (there === "file") {
      return true;
    }
    if (there === "folder") {
      return (await filesUnder(root, path)).some((file) => !gone.has(file));
    }
    for (const folder of foldersAbove(path)) {
      if ((await entryAt(root, folder)) === "file") {
        return !gone.has(folder);
      }
    }
    return false;
  }
}
