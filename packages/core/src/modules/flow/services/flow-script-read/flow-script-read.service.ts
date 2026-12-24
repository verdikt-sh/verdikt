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
  origin: Pick<FlowOrigin, "source" | "dir">;
  path: string;
}

export interface FrozenScriptsInput extends Omit<FrozenScriptInput, "path"> {
  task: TaskScripts | null;
}

export interface FrozenScripts {
  scripts: Map<string, FrozenScript>;
  unread: UnreadScript[];
  brought: BroughtScript[];
}

interface ProjectScriptRead {
  script: FrozenScript;
  unread: UnreadScript | null;
  isBrought: boolean;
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
    };
    const reads = await Promise.all(
      this.copies.scriptsRunBy(definition, ref.level).map(async (path) => {
        const at = { flow, origin, path };
        return ref.level !== "project" || copied.has(path)
          ? { script: await this.one(at), unread: null, isBrought: false }
          : await this.inProject(at, task);
      }),
    );
    for (const { script, unread, isBrought } of reads) {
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
      return { script: await this.one(at), unread: null, isBrought };
    }
    const there = await this.textIn(task.worktree, path);
    if (there.kind !== "file") {
      const missing = there.kind === "missing";
      const isBrought = missing && task.ownsWorktree;
      return {
        script: await this.one(at),
        unread: isBrought ? null : { path, missing },
        isBrought,
      };
    }
    const held = this.frozenAs(at, there.content);
    const script = (await this.newer(at, { held, task })) ?? held;
    return { script, unread: null, isBrought: script !== held };
  }

  private async newer(
    at: FrozenScriptInput,
    { held, task }: { held: FrozenScript; task: TaskScripts },
  ): Promise<FrozenScript | null> {
    const bytes = await this.bytesOf(at.origin, at.path);
    const content = bytes === null ? null : strictUtf8(bytes);
    if (content === null || content === held.content) {
      return null;
    }
    return (await task.isUntouched(held)) ? this.frozenAs(at, content) : null;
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
