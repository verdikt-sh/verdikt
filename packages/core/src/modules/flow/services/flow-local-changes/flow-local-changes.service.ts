import { Inject, Injectable } from "@nestjs/common";
import { SCRIPT_MAX_BYTES } from "@repo/core/libs/fs/script-file";
import {
  FLOW_DISK_PORT,
  type FlowDiskPort,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import type {
  ListedLocalFile,
  LocalFileChange,
} from "@repo/core/modules/flow/domain/flow/local-flow.types";
import type { LocalFileResponseDto } from "@repo/core/modules/flow/queries/get-flow/get-flow.response.dto";
import type { RepoBase } from "@repo/core/modules/repo/repo.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";

export interface LocalFilesAt {
  root: string;
  base: RepoBase;
  files: readonly LocalFileChange[];
}

export interface LocalFilesToDiscard extends Omit<LocalFilesAt, "base"> {
  base: RepoBase | null;
  listed: readonly ListedLocalFile[];
  onlyWith: string | null;
}

export interface LocalFilesDiscarded {
  restored: number;
  deleted: number;
  kept: number;
}

const STRICT_UTF8 = new TextDecoder("utf-8", { fatal: true });

function textOf(bytes: Uint8Array | null): string | null {
  if (bytes === null) {
    return null;
  }
  try {
    return STRICT_UTF8.decode(bytes);
  } catch {
    return null;
  }
}

@Injectable()
export class FlowLocalChangesService {
  public constructor(
    @Inject(FLOW_DISK_PORT) private readonly disk: FlowDiskPort,
    private readonly repos: RepoService,
    private readonly trust: TrustService,
  ) {}

  public async filesOf(
    input: LocalFilesAt,
  ): Promise<{ files: LocalFileResponseDto[] }> {
    return {
      files: await Promise.all(
        input.files.map(async (file) => {
          const [digest, diff] = await Promise.all([
            this.disk.digestOf({ place: input.root, path: file.path }),
            this.diffOf(input, file),
          ]);
          return {
            ...file,
            discarded: file.discarded && digest !== null,
            digest,
            diff,
          };
        }),
      ),
    };
  }

  public async listed({
    root,
    files,
  }: Omit<LocalFilesAt, "base">): Promise<ListedLocalFile[]> {
    const read = await Promise.all(
      files
        .filter((file) => file.discarded)
        .map(async ({ path, change }) => ({
          path,
          change,
          digest: await this.disk.digestOf({ place: root, path }),
        })),
    );
    return read.filter(({ digest }) => digest !== null);
  }

  public async discard({
    root,
    base,
    files,
    listed,
    onlyWith,
  }: LocalFilesToDiscard): Promise<LocalFilesDiscarded | null> {
    const now = new Map(
      (await this.listed({ root, files })).map((file) => [file.path, file]),
    );
    const touched = listed.filter(({ path, change, digest }) => {
      const file = now.get(path);
      return file?.change === change && file.digest === digest;
    });
    if (!(await this.mayTouch({ root, touched, onlyWith }))) {
      return null;
    }
    const restore = touched
      .filter((file) => file.change !== "new")
      .map((file) => file.path);
    const restored =
      restore.length === 0 ||
      (base !== null &&
        (await this.repos.restoreFiles({
          root,
          commit: base.commit,
          paths: restore,
        })));
    if (!restored) {
      return null;
    }
    const removed = await Promise.all(
      touched
        .filter((file) => file.change === "new")
        .map((file) => this.disk.removeFile({ place: root, path: file.path })),
    );
    if (removed.includes(false)) {
      return null;
    }
    return {
      restored: restore.length,
      deleted: removed.length,
      kept: listed.length - touched.length,
    };
  }

  private async mayTouch({
    root,
    touched,
    onlyWith,
  }: {
    root: string;
    touched: readonly ListedLocalFile[];
    onlyWith: string | null;
  }): Promise<boolean> {
    if (onlyWith === null) {
      return true;
    }
    const needed = touched.find(({ path }) => path === onlyWith);
    if (needed?.change !== "new") {
      return needed !== undefined;
    }
    const { kind } = await this.disk.scriptAt({ place: root, path: onlyWith });
    return kind === "file";
  }

  private async diffOf(
    { root, base }: LocalFilesAt,
    { path, change }: LocalFileChange,
  ): Promise<LocalFileResponseDto["diff"]> {
    const [before, after] = await Promise.all([
      change === "new"
        ? ""
        : this.baseText({ root, commit: base.commit, path }),
      change === "deleted" ? "" : this.workingTreeText(root, path),
    ]);
    return before === null || after === null
      ? null
      : this.trust.diffBetween(before, after);
  }

  public async baseText({
    root,
    commit,
    path,
  }: {
    root: string;
    commit: string;
    path: string;
  }): Promise<string | null> {
    const blob = await this.repos.baseFile({
      root,
      commit,
      path,
      maxBytes: SCRIPT_MAX_BYTES,
    });
    return blob?.mode === "file" ? textOf(blob.bytes) : null;
  }

  public async workingTreeText(
    root: string,
    path: string,
  ): Promise<string | null> {
    const read = await this.disk.readScript({ place: root, path });
    return read.kind === "file" ? textOf(read.bytes) : null;
  }
}
