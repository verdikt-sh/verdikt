import { Inject, Injectable } from "@nestjs/common";
import { sameContent } from "@repo/core/libs/fs/same-content";
import { SCRIPT_MAX_BYTES } from "@repo/core/libs/fs/script-file";
import {
  FLOW_DISK_PORT,
  type FlowDiskPort,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import type {
  LocalFileChange,
  LocalFlow,
} from "@repo/core/modules/flow/domain/flow/local-flow.types";
import {
  type RepoBase,
  RepoService,
} from "@repo/core/modules/repo/repo.service";

export interface ScriptChangesInput {
  place: string;
  commit: string;
  paths: readonly string[];
}

interface ScriptChangeInput {
  place: string;
  commit: string;
  path: string;
}

interface FilesAtInput {
  root: string;
  base: RepoBase;
  files: readonly LocalFileChange[];
}

export interface LocalFlowsInput {
  root: string;
  base: RepoBase;
  locals: ReadonlyMap<string, LocalFlow>;
  onlyLocal: ReadonlySet<string>;
}

interface Comparison {
  change: LocalFileChange;
  confirmed: boolean;
}

type SinceFork = "changed" | "behind" | "unknown";

function pathOf({ path }: LocalFileChange): string {
  return path;
}

@Injectable()
export class FlowLocalFilesService {
  public constructor(
    @Inject(FLOW_DISK_PORT) private readonly disk: FlowDiskPort,
    private readonly repos: RepoService,
  ) {}

  public async changedScripts({
    place,
    commit,
    paths,
  }: ScriptChangesInput): Promise<ReadonlyMap<string, LocalFileChange>> {
    const compared = (
      await Promise.all(
        [...new Set(paths)].map((path) =>
          this.compared({ place, commit, path }),
        ),
      )
    ).filter((found) => found !== null);
    const unconfirmed = compared.filter(({ confirmed }) => !confirmed);
    const edited =
      unconfirmed.length === 0
        ? null
        : await this.repos.changedFiles({
            root: place,
            commit,
            paths: unconfirmed.map(({ change }) => change.path),
          });
    return new Map(
      compared
        .filter(
          ({ change, confirmed }) =>
            confirmed || edited?.has(change.path) !== false,
        )
        .map(({ change }) => [change.path, change]),
    );
  }

  public async settled({
    root,
    base,
    locals,
    onlyLocal,
  }: LocalFlowsInput): Promise<ReadonlyMap<string, LocalFlow>> {
    const files = [
      ...new Map(
        [...locals.values()]
          .flatMap((local) => local.files)
          .map((file) => [file.path, file]),
      ).values(),
    ];
    if (files.length === 0) {
      return locals;
    }
    const added = files.filter(({ change }) => change === "new").map(pathOf);
    const [sinceFork, held, replaceable] = await Promise.all([
      this.sinceFork({ root, base, files }),
      added.length === 0 ? null : this.repos.heldFiles({ root, paths: added }),
      this.replaceable(root, files),
    ]);
    const mayDiscard = ({ path, change, discarded }: LocalFileChange) =>
      discarded &&
      sinceFork.get(path) === "changed" &&
      (change === "new" ? held : replaceable)?.has(path) === true;
    return new Map(
      [...locals]
        .filter(
          ([name, local]) =>
            onlyLocal.has(name) ||
            !local.files.every(({ path }) => sinceFork.get(path) === "behind"),
        )
        .map(([name, local]) => [
          name,
          {
            flow: local.flow,
            files: local.files.map((file) => ({
              ...file,
              discarded: mayDiscard(file),
            })),
          },
        ]),
    );
  }

  private async compared({
    place,
    commit,
    path,
  }: ScriptChangeInput): Promise<Comparison | null> {
    const [onDisk, atBase] = await Promise.all([
      this.disk.readScript({ place, path }),
      this.repos.baseFile({
        root: place,
        commit,
        path,
        maxBytes: SCRIPT_MAX_BYTES,
      }),
    ]);
    if (atBase?.mode === "unread") {
      return null;
    }
    const found = (
      change: LocalFileChange["change"],
      confirmed: boolean,
    ): Comparison => ({
      change: { path, change, discarded: onDisk.kind !== "unreadable" },
      confirmed,
    });
    if (atBase === null) {
      return onDisk.kind === "missing" ? null : found("new", true);
    }
    if (onDisk.kind === "missing") {
      return found("deleted", true);
    }
    if (onDisk.kind === "file" && atBase.mode === "file") {
      return atBase.bytes !== null && sameContent(atBase.bytes, onDisk.bytes)
        ? null
        : found("changed", false);
    }
    return onDisk.kind === atBase.mode
      ? null
      : found("changed", onDisk.kind !== "too-big");
  }

  private async sinceFork({
    root,
    base,
    files,
  }: FilesAtInput): Promise<ReadonlyMap<string, SinceFork>> {
    const all = (since: SinceFork): ReadonlyMap<string, SinceFork> =>
      new Map(files.map(({ path }) => [path, since]));
    const { fork } = await this.repos.forkOf({ root, base });
    if (fork === base.commit) {
      return all("changed");
    }
    const changed =
      fork === null
        ? null
        : await this.repos.changedFiles({
            root,
            commit: fork,
            paths: files.map(pathOf),
          });
    if (fork === null || changed === null) {
      return all("unknown");
    }
    return new Map(
      await Promise.all(
        files.map(async ({ path, change }): Promise<[string, SinceFork]> => {
          if (changed.has(path)) {
            return [path, "changed"];
          }
          if (change === "deleted") {
            return [path, "behind"];
          }
          const atFork = await this.repos.baseFile({
            root,
            commit: fork,
            path,
            maxBytes: 0,
          });
          if (atFork === null) {
            return [path, "changed"];
          }
          return [path, atFork.mode === "unread" ? "unknown" : "behind"];
        }),
      ),
    );
  }

  private async replaceable(
    root: string,
    files: readonly LocalFileChange[],
  ): Promise<ReadonlySet<string>> {
    const free = await Promise.all(
      files
        .filter(({ change }) => change !== "new")
        .map(async ({ path }) =>
          (await this.disk.canReplace({ place: root, path })) ? path : null,
        ),
    );
    return new Set(free.filter((path) => path !== null));
  }
}
