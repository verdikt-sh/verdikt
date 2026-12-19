import { Inject, Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { SCRIPT_MAX_BYTES, strictUtf8 } from "@repo/core/libs/fs/script-file";
import {
  FLOW_DISK_PORT,
  type FlowDiskPort,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import type {
  Flow,
  FlowOrigin,
  FrozenScript,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";

export interface FrozenScriptsInput {
  flow: Flow;
  origin: FlowOrigin;
}

export interface FrozenScriptInput extends FrozenScriptsInput {
  path: string;
}

@Injectable()
export class FlowScriptReadService {
  public constructor(
    @Inject(FLOW_DISK_PORT) private readonly disk: FlowDiskPort,
    private readonly repos: RepoService,
    private readonly trust: TrustService,
  ) {}

  public async frozen({
    flow,
    origin,
  }: FrozenScriptsInput): Promise<Map<string, FrozenScript>> {
    const paths = new Set(
      (flow.definition?.steps ?? []).flatMap((step) =>
        step.kind === "unknown"
          ? []
          : [
              ...(step.kind === "script" ? [step.path] : []),
              ...(step.notify === null ? [] : [step.notify.path]),
              ...(step.kind === "ask" || step.kind === "choose"
                ? []
                : (step.outputs ?? []).flatMap(({ refresh }) =>
                    refresh === null ? [] : [refresh],
                  )),
            ],
      ),
    );
    return new Map(
      await Promise.all(
        [...paths].map(async (path): Promise<[string, FrozenScript]> => [
          path,
          await this.one({ flow, origin, path }),
        ]),
      ),
    );
  }

  public async one({
    flow,
    origin,
    path,
  }: FrozenScriptInput): Promise<FrozenScript> {
    const content = this.textOf(path, await this.bytesOf(origin, path));
    return {
      level: flow.ref.level,
      root: flow.ref.repoPath ?? origin.dir,
      path,
      fingerprint: this.trust.fingerprintOf(content),
      content,
    };
  }

  private async bytesOf(
    { source, dir }: FlowOrigin,
    path: string,
  ): Promise<Uint8Array | null> {
    if (source?.kind === "base") {
      const blob = await this.repos.baseFile({
        root: dir,
        commit: source.commit,
        path,
        maxBytes: SCRIPT_MAX_BYTES,
      });
      return blob?.mode === "file" ? blob.bytes : null;
    }
    const read = await this.disk.readScript({ place: dir, path });
    return read.kind === "file" ? read.bytes : null;
  }

  private textOf(path: string, bytes: Uint8Array | null): string {
    const text = bytes === null ? null : strictUtf8(bytes);
    if (text === null) {
      throw new ArgumentInvalidException(
        `the script ./${path} of a flow is not a regular UTF-8 file of at most 256 KiB`,
        { metadata: { path } },
      );
    }
    return text;
  }
}
