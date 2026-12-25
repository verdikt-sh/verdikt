import { Injectable } from "@nestjs/common";
import { SCRIPT_MAX_BYTES, strictUtf8 } from "@repo/core/libs/fs/script-file";
import { FlowScriptUnreadableException } from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import type { FrozenScript } from "@repo/core/modules/flow/domain/flow/flow.types";
import type { ExpandInput } from "@repo/core/modules/flow/services/flow-start-check/flow-start.types";
import type { GitTreeBlob } from "@repo/core/modules/git/git.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import {
  LAUNCH_SCRIPT_PATH,
  TrustService,
} from "@repo/core/modules/trust/trust.service";

export type LaunchScriptInput = Pick<
  ExpandInput,
  "repoId" | "startRef" | "taskId"
>;

export type LaunchScriptPlace = Omit<LaunchScriptInput, "taskId">;

@Injectable()
export class LaunchScriptService {
  public constructor(
    private readonly repos: RepoService,
    private readonly trust: TrustService,
  ) {}

  public async of({
    taskId,
    ...place
  }: LaunchScriptInput): Promise<FrozenScript | null> {
    if (taskId !== null) {
      return null;
    }
    const { root, blob } = await this.readAt(place);
    const content =
      blob?.mode === "file" && blob.bytes !== null
        ? strictUtf8(blob.bytes)
        : null;
    return content === null
      ? null
      : {
          level: "project",
          root,
          path: LAUNCH_SCRIPT_PATH,
          fingerprint: this.trust.fingerprintOf(content),
          content,
        };
  }

  public async isAt(place: LaunchScriptPlace): Promise<boolean> {
    const { blob } = await this.readAt(place);
    return blob !== null;
  }

  private async readAt({
    repoId,
    startRef,
  }: LaunchScriptPlace): Promise<{ root: string; blob: GitTreeBlob | null }> {
    const { root } = await this.repos.get(repoId);
    const start = await this.repos.startAt({ root, ref: startRef });
    const commit = start?.commit ?? (await this.repos.headOf(root));
    if (commit === null) {
      return { root, blob: null };
    }
    const blob = await this.repos.baseFile({
      root,
      commit,
      path: LAUNCH_SCRIPT_PATH,
      maxBytes: SCRIPT_MAX_BYTES,
    });
    if (blob?.mode === "unread") {
      throw new FlowScriptUnreadableException(
        "git could not read launch.sh at the commit the worktree starts from",
        { metadata: { scripts: [LAUNCH_SCRIPT_PATH] } },
      );
    }
    return { root, blob };
  }
}
