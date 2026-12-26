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
import type { BroughtScript } from "@repo/core/modules/flow/domain/flow/brought-script.types";
import type { FlowOrigin } from "@repo/core/modules/flow/domain/flow/flow-origin.types";
import type {
  Flow,
  FrozenScript,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { UnreadScript } from "@repo/core/modules/flow/domain/flow/unread-script.types";
import { LocalCopyDomainService } from "@repo/core/modules/flow/domain/services/local-copy/local-copy.domain-service";
import type { TaskScripts } from "@repo/core/modules/flow/services/task-scripts/task-scripts.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";

export interface FrozenScriptInput {
  flow: Flow;
  origin: Pick<FlowOrigin, "source" | "dir" | "commit">;
  path: string;
}

export interface FrozenScriptsInput extends Omit<FrozenScriptInput, "path"> {
  task: TaskScripts | null;
}

export interface FrozenScripts {
  scripts: Map<string, FrozenScript>;
  unread: UnreadScript[];
  brought: BroughtScript[];
  keepsTaskChange: boolean;
}

interface ProjectScriptRead {
  script: FrozenScript;
  unread: UnreadScript | null;
  isBrought: boolean;
  keepsTaskChange: boolean;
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
    task,
  }: FrozenScriptsInput): Promise<FrozenScripts> {
    const { definition, ref } = flow;
    const copied = new Set(this.copies.workflowsRunBy(definition, ref.level));
    const found: FrozenScripts = {
      scripts: new Map(),
      unread: [],
      brought: [],
      keepsTaskChange: false,
    };
    const reads = await Promise.all(
      this.copies.scriptsRunBy(definition, ref.level).map(async (path) => {
        const at = { flow, origin, path };
        return ref.level !== "project" || copied.has(path)
          ? {
              script: await this.one(at),
              unread: null,
              isBrought: false,
              keepsTaskChange: false,
            }
          : await this.inProject(at, task);
      }),
    );
    for (const { script, unread, isBrought, keepsTaskChange } of reads) {
      found.keepsTaskChange ||= keepsTaskChange;
      const { path, fingerprint } = script;
      found.scripts.set(path, script);
      if (unread !== null) {
        found.unread.push(unread);
      }
      if (isBrought) {
        found.brought.push({ path, fingerprint });
      }
    }
    return found;
  }

  private async inProject(
    at: FrozenScriptInput,
    task: TaskScripts | null,
  ): Promise<ProjectScriptRead> {
    const { path, origin } = at;
    if (task === null) {
      const isBrought = origin.source?.kind === "working-tree";
      return {
        script: await this.one(at),
        unread: null,
        isBrought,
        keepsTaskChange: false,
      };
    }
    const there = await this.textIn(task.worktree, path);
    if (there.kind !== "file") {
      const missing = there.kind === "missing";
      if (origin.commit === null && origin.dir === task.worktree) {
        return {
          script: this.frozenAs(at, ""),
          unread: { path, missing },
          isBrought: false,
          keepsTaskChange: false,
        };
      }
      const isBrought = missing && task.ownsWorktree;
      return {
        script: await this.one(at),
        unread: isBrought ? null : { path, missing },
        isBrought,
        keepsTaskChange: false,
      };
    }
    const held = this.frozenAs(at, there.content);
    const content = this.readable(await this.bytesOf(origin, path));
    const differs = content !== null && content !== held.content;
    const isBrought = differs && (await task.isUntouched(held));
    return {
      script: isBrought ? this.frozenAs(at, content) : held,
      unread: null,
      isBrought,
      keepsTaskChange: differs && !isBrought,
    };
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
    { dir, commit }: FrozenScriptInput["origin"],
    path: string,
  ): Promise<Uint8Array | null> {
    if (commit !== null) {
      const blob = await this.repos.baseFile({
        root: dir,
        commit,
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
