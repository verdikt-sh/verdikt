import { Injectable } from "@nestjs/common";
import type {
  CodeSwitch,
  DocumentMove,
} from "@repo/core/modules/checkpoint/domain/checkpoint/checkpoint.types";
import type { CodeWorkspace } from "@repo/core/modules/checkpoint/services/checkpoint-taking/checkpoint-taking.service";
import { GitService } from "@repo/core/modules/git/git.service";
import {
  filedDocumentIn,
  RUN_DOCUMENTS,
  runDocumentsOf,
} from "@repo/sdk/variant-path";

export interface SwitchTargetInput {
  checkpoint: string;
  now: string;
  left: string | null;
  carried: readonly string[];
}

const IGNORE_RULES = /(?:^|\/)\.gitignore$/u;

function isIn(path: string, folders: readonly string[]): boolean {
  return folders.some(
    (folder) => path === folder || path.startsWith(`${folder}/`),
  );
}

@Injectable()
export class SwitchTargetService {
  public constructor(private readonly git: GitService) {}

  public async made(
    { root, taskFolder }: CodeWorkspace,
    { checkpoint, now, left, carried }: SwitchTargetInput,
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
    const renamed = new Map<string, string>();
    for (const { path, change } of changes) {
      const name =
        taskFolder !== null && path.startsWith(`${taskFolder}/`)
          ? path.slice(taskFolder.length + 1)
          : null;
      if (name === null ? isIn(path, carried) : name.includes("/")) {
        code.push(path);
      } else if (name !== null && change !== "deleted" && left !== null) {
        renamed.set(path, `${taskFolder}/${runDocumentsOf(left)}/${name}`);
      }
    }
    if (changes.some(({ path }) => IGNORE_RULES.test(path))) {
      const added = changes.flatMap(({ path, change }) =>
        change === "added" && !renamed.has(path) ? [path] : [],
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
    return changes.flatMap(({ path, change }) => {
      const filed =
        taskFolder !== null && path.startsWith(`${taskFolder}/`)
          ? filedDocumentIn(path.slice(taskFolder.length + 1))
          : null;
      return filed?.slug === RUN_DOCUMENTS && change !== "deleted"
        ? [{ from: `${taskFolder}/${filed.file}`, to: path }]
        : [];
    });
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
