import { Inject, Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import {
  SCRIPT_MAX_BYTES,
  type ScriptText,
  scriptTextOf,
  strictUtf8,
} from "@repo/core/libs/fs/script-file";
import {
  FLOW_DISK_PORT,
  type FlowDiskPort,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import type {
  Flow,
  FlowOrigin,
  FrozenScript,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { UnreadScript } from "@repo/core/modules/flow/domain/flow/unread-script.types";
import { LocalCopyDomainService } from "@repo/core/modules/flow/domain/services/local-copy/local-copy.domain-service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";

export interface FrozenScriptInput {
  flow: Flow;
  origin: Pick<FlowOrigin, "source" | "dir">;
  path: string;
}

export interface FrozenScriptsInput extends Omit<FrozenScriptInput, "path"> {
  worktree: string | null;
}

export interface FrozenScripts {
  scripts: Map<string, FrozenScript>;
  unread: UnreadScript[];
}

@Injectable()
export class FlowScriptReadService {
  public constructor(
    @Inject(FLOW_DISK_PORT) private readonly disk: FlowDiskPort,
    private readonly repos: RepoService,
    private readonly trust: TrustService,
    private readonly copies: LocalCopyDomainService,
  ) {}

  public async frozen({
    flow,
    origin,
    worktree,
  }: FrozenScriptsInput): Promise<FrozenScripts> {
    const { definition, ref } = flow;
    const copied = new Set(this.copies.workflowsRunBy(definition, ref.level));
    const place = ref.level === "project" ? worktree : null;
    const unread: UnreadScript[] = [];
    const scripts = await Promise.all(
      this.copies
        .scriptsRunBy(definition, ref.level)
        .map(async (path): Promise<[string, FrozenScript]> => {
          if (place !== null && !copied.has(path)) {
            const text = await this.textIn(place, path);
            if (text.kind === "file") {
              return [
                path,
                this.frozenAs({ flow, origin, path }, text.content),
              ];
            }
            unread.push({ path, missing: text.kind === "missing" });
          }
          return [path, await this.one({ flow, origin, path })];
        }),
    );
    return { scripts: new Map(scripts), unread };
  }

  public async one(input: FrozenScriptInput): Promise<FrozenScript> {
    const { origin, path } = input;
    return this.frozenAs(
      input,
      this.textOf(path, await this.bytesOf(origin, path)),
    );
  }

  public async suggesting({
    flow,
    origin,
  }: Omit<FrozenScriptInput, "path">): Promise<FrozenScript[]> {
    const paths = new Set(
      (flow.definition?.inputs ?? []).flatMap(({ suggest }) =>
        suggest === null ? [] : [suggest],
      ),
    );
    const scripts = await Promise.all(
      [...paths].map(async (path) => {
        const text = this.readable(await this.bytesOf(origin, path));
        return text === null
          ? []
          : [this.frozenAs({ flow, origin, path }, text)];
      }),
    );
    return scripts.flat();
  }

  private async textIn(place: string, path: string): Promise<ScriptText> {
    return scriptTextOf(await this.disk.readScript({ place, path }));
  }

  private frozenAs(
    { flow, origin, path }: FrozenScriptInput,
    content: string,
  ): FrozenScript {
    return {
      level: flow.ref.level,
      root: flow.ref.repoPath ?? origin.dir,
      path,
      fingerprint: this.trust.fingerprintOf(content),
      content,
    };
  }

  private async bytesOf(
    { source, dir }: FrozenScriptInput["origin"],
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

  private readable(bytes: Uint8Array | null): string | null {
    return bytes === null ? null : strictUtf8(bytes);
  }

  private textOf(path: string, bytes: Uint8Array | null): string {
    const text = this.readable(bytes);
    if (text === null) {
      throw new ArgumentInvalidException(
        `the script ./${path} of a flow is not a regular UTF-8 file of at most 256 KiB`,
        { metadata: { path } },
      );
    }
    return text;
  }
}
