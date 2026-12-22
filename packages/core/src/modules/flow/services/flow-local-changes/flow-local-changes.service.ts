import { Inject, Injectable } from "@nestjs/common";
import { SCRIPT_MAX_BYTES } from "@repo/core/libs/fs/script-file";
import {
  FLOW_DISK_PORT,
  type FlowDiskPort,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import type { LocalFileChange } from "@repo/core/modules/flow/domain/flow/local-flow.types";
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
}

export interface LocalFilesDiscarded {
  restored: number;
  deleted: number;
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
        input.files.map(async (file) => ({
          ...file,
          diff: await this.diffOf(input, file),
        })),
      ),
    };
  }

  public async discard({
    root,
    base,
    files,
  }: LocalFilesToDiscard): Promise<LocalFilesDiscarded | null> {
    const restore = files
      .filter((file) => file.change !== "new")
      .map((file) => file.path);
    const removed = await Promise.all(
      files
        .filter((file) => file.change === "new")
        .map((file) => this.disk.removeFile({ place: root, path: file.path })),
    );
    const restored =
      restore.length === 0 ||
      (base !== null &&
        (await this.repos.restoreFiles({
          root,
          commit: base.commit,
          paths: restore,
        })));
    if (!restored || removed.includes(false)) {
      return null;
    }
    return { restored: restore.length, deleted: removed.length };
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
