import { dirname, extname } from "node:path";

import { Injectable } from "@nestjs/common";
import type {
  CodeSwitch,
  DocumentMove,
} from "@repo/core/modules/checkpoint/domain/checkpoint/checkpoint.types";
import type { CodeWorkspace } from "@repo/core/modules/checkpoint/services/checkpoint-taking/checkpoint-taking.service";
import { type GitChange, GitService } from "@repo/core/modules/git/git.service";
import {
  filedDocumentIn,
  playedRunIn,
  RUN_DOCUMENTS,
  runDocumentsOf,
} from "@repo/sdk/variant-path";

export interface ReturningDocuments {
  runKey: string;
  former: string | null;
}

export interface SwitchTargetInput {
  checkpoint: string;
  now: string;
  left: string | null;
  back: ReturningDocuments | null;
  carried: readonly string[];
}

const DOCUMENT_MAX_BYTES = 16 * 1024 * 1024;

const IGNORE_RULES = /(?:^|\/)\.gitignore$/u;

function isIn(path: string, folders: readonly string[]): boolean {
  return folders.some(
    (folder) => path === folder || path.startsWith(`${folder}/`),
  );
}

function isSame(
  one: Uint8Array | undefined,
  other: Uint8Array | undefined,
): boolean {
  return (
    one !== undefined &&
    other !== undefined &&
    one.length > 0 &&
    Buffer.compare(one, other) === 0
  );
}

function namedApart(path: string, number: number): string {
  const extension = extname(path);
  const stem = path.slice(0, path.length - extension.length);
  return `${stem}-${String(number)}${extension}`;
}

@Injectable()
export class SwitchTargetService {
  public constructor(private readonly git: GitService) {}

  public async made(
    { root, taskFolder }: CodeWorkspace,
    { checkpoint, now, left, back, carried }: SwitchTargetInput,
  ): Promise<string | null> {
    const changes = await this.git.changesBetween({
      root,
      from: checkpoint,
      to: now,
    });
    if (changes === null) {
      return null;
    }
    const code: string[] = [];
    const { returned, renamed } = await this.asideOf(root, {
      changes: changes.filter(({ change }) => change !== "deleted"),
      checkpoint,
      now,
      taskFolder,
      back,
    });
    for (const { path, change } of changes) {
      const name =
        taskFolder !== null && path.startsWith(`${taskFolder}/`)
          ? path.slice(taskFolder.length + 1)
          : null;
      if (returned.has(path) || renamed.has(path)) {
        continue;
      }
      if (name === null ? isIn(path, carried) : name.includes("/")) {
        code.push(path);
      } else if (name !== null && change !== "deleted" && left !== null) {
        renamed.set(path, `${taskFolder}/${runDocumentsOf(left)}/${name}`);
      }
    }
    const apart = await this.keptApart(root, { now, taskFolder, renamed });
    for (const [path, free] of apart) {
      renamed.set(path, free);
    }
    if (changes.some(({ path }) => IGNORE_RULES.test(path))) {
      const added = changes.flatMap(({ path, change }) =>
        change === "added" && !renamed.has(path) && !returned.has(path)
          ? [path]
          : [],
      );
      code.push(...(await this.leftToIgnore(root, { checkpoint, now, added })));
    }
    const tree = await this.git.takePaths({
      root,
      tree: checkpoint,
      from: now,
      paths: code,
      renamed,
    });
    return tree === null
      ? null
      : this.git.commitTree({
          root,
          tree,
          parent: checkpoint,
          message: "Verdikt checkpoint: the code a run starts from",
        });
  }

  public async documentsMoved(
    { root, taskFolder }: CodeWorkspace,
    { now, target }: Pick<CodeSwitch, "now" | "target">,
  ): Promise<DocumentMove[]> {
    const changes = await this.git.changesBetween({
      root,
      from: now,
      to: target,
    });
    if (changes === null) {
      throw new Error("git could not tell which documents a switch moved");
    }
    const gone = new Set(
      changes.flatMap(({ path, change }) =>
        change === "deleted" ? [path] : [],
      ),
    );
    const setAside = changes.flatMap(({ path, change }) => {
      const filed = this.asideIn(path, taskFolder);
      if (filed === null || change === "deleted") {
        return [];
      }
      const { file, key } = filed;
      const own = `${taskFolder}/${runDocumentsOf(playedRunIn(key)?.key ?? key)}/${file}`;
      const isRenamed = own !== path && gone.delete(own);
      return [{ from: isRenamed ? own : `${taskFolder}/${file}`, to: path }];
    });
    const returned = [...gone].flatMap((path) => {
      const filed = this.asideIn(path, taskFolder);
      return filed === null
        ? []
        : [{ from: path, to: `${taskFolder}/${filed.file}` }];
    });
    return [...setAside, ...returned];
  }

  private asideIn(
    path: string,
    taskFolder: string | null,
  ): { key: string; file: string } | null {
    const filed =
      taskFolder !== null && path.startsWith(`${taskFolder}/`)
        ? filedDocumentIn(path.slice(taskFolder.length + 1))
        : null;
    return filed?.slug === RUN_DOCUMENTS && filed.key !== null
      ? { key: filed.key, file: filed.file }
      : null;
  }

  private async asideOf(
    root: string,
    {
      changes,
      checkpoint,
      now,
      taskFolder,
      back,
    }: {
      changes: readonly GitChange[];
      taskFolder: string | null;
    } & Pick<SwitchTargetInput, "checkpoint" | "now" | "back">,
  ): Promise<{ returned: Set<string>; renamed: Map<string, string> }> {
    const returned = new Set<string>();
    const renamed = new Map<string, string>();
    const aside = changes.flatMap(({ path }) => {
      const filed = this.asideIn(path, taskFolder);
      return filed !== null && filed.key === back?.runKey
        ? [{ path, file: filed.file }]
        : [];
    });
    if (aside.length === 0 || taskFolder === null) {
      return { returned, renamed };
    }
    const wanted = new Set(aside.map(({ file }) => file));
    const paths = new Set(aside.map(({ path }) => path));
    const [there, own] = await Promise.all([
      this.documentsIn(root, {
        commit: now,
        folder: taskFolder,
        isWanted: (path) => paths.has(path),
      }),
      this.documentsIn(root, {
        commit: checkpoint,
        folder: taskFolder,
        isWanted: (path) => wanted.has(path.slice(taskFolder.length + 1)),
      }),
    ]);
    const former = back?.former ?? null;
    for (const { path, file } of aside) {
      if (isSame(there.get(path), own.get(`${taskFolder}/${file}`))) {
        returned.add(path);
      } else if (former !== null) {
        renamed.set(path, `${taskFolder}/${runDocumentsOf(former)}/${file}`);
      }
    }
    return { returned, renamed };
  }

  private async keptApart(
    root: string,
    {
      now,
      taskFolder,
      renamed,
    }: {
      now: string;
      taskFolder: string | null;
      renamed: ReadonlyMap<string, string>;
    },
  ): Promise<Map<string, string>> {
    const apart = new Map<string, string>();
    if (renamed.size === 0 || taskFolder === null) {
      return apart;
    }
    const folders = [...renamed.values()].map((path) => dirname(path));
    const files = await this.documentsIn(root, {
      commit: now,
      folder: taskFolder,
      isWanted: (path) => renamed.has(path) || isIn(path, folders),
    });
    const taken = new Set([...files.keys(), ...renamed.values()]);
    for (const [from, to] of renamed) {
      if (files.has(to) && !isSame(files.get(from), files.get(to))) {
        let number = 2;
        let free = namedApart(to, number);
        while (taken.has(free) && !isSame(files.get(free), files.get(to))) {
          number += 1;
          free = namedApart(to, number);
        }
        taken.add(free);
        apart.set(to, free);
      }
    }
    return apart;
  }

  private async documentsIn(
    root: string,
    {
      commit,
      folder,
      isWanted,
    }: { commit: string; folder: string; isWanted: (path: string) => boolean },
  ): Promise<Map<string, Uint8Array>> {
    const files = await this.git.treeFiles({
      root,
      commit,
      folder,
      keep: (path) => isWanted(`${folder}/${path}`),
      maxBytes: DOCUMENT_MAX_BYTES,
    });
    if (files === null) {
      throw new Error("git could not read the documents of a task");
    }
    return new Map(
      files.map(({ path, bytes }) => [`${folder}/${path}`, bytes]),
    );
  }

  private async leftToIgnore(
    root: string,
    {
      checkpoint,
      now,
      added,
    }: { checkpoint: string; now: string; added: readonly string[] },
  ): Promise<string[]> {
    const staged = await this.git.commitOf({ root, revision: `${now}^2` });
    const loose = await this.git.changesBetween({
      root,
      from: staged ?? `${now}^1`,
      to: now,
    });
    if (loose === null) {
      throw new Error("git could not tell the files no commit holds");
    }
    const untracked = new Set(
      loose.flatMap(({ path, change }) => (change === "added" ? [path] : [])),
    );
    return this.git.ignoredIn({
      root,
      commit: checkpoint,
      paths: added.filter((path) => untracked.has(path)),
    });
  }
}
