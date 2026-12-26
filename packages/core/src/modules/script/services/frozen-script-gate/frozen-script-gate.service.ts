import { join } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import type { FrozenScript } from "@repo/core/modules/flow/flow.service";
import {
  SCRIPT_DISK_PORT,
  type ScriptDiskPort,
} from "@repo/core/modules/script/adapters/script-disk/script-disk.port";
import {
  type TrustQuestion,
  TrustService,
} from "@repo/core/modules/trust/trust.service";

export interface GateInput {
  script: FrozenScript;
  worktree: string;
}

export interface PlacedGateInput {
  script: FrozenScript;
  place: string;
}

export type GateVerdict =
  | { kind: "open" }
  | { kind: "changed"; content: string | null }
  | { kind: "untrusted"; question: TrustQuestion };

@Injectable()
export class FrozenScriptGateService {
  public constructor(
    @Inject(SCRIPT_DISK_PORT) private readonly disk: ScriptDiskPort,
    private readonly trust: TrustService,
  ) {}

  public folderOf({ script, place }: PlacedGateInput): string {
    return script.level === "project" ? place : script.root;
  }

  public verdictIn(input: PlacedGateInput): Promise<GateVerdict> {
    return this.verdict({
      script: input.script,
      worktree: this.folderOf(input),
    });
  }

  public pathOf(script: FrozenScript): string {
    return script.level === "project"
      ? script.path
      : join(script.root, script.path);
  }

  public async fromCopy<T>(
    script: FrozenScript,
    run: (path: string) => Promise<T>,
  ): Promise<T> {
    const copy = await this.disk.copyOf({
      name: script.path,
      content: script.content,
    });
    try {
      return await run(copy.path);
    } finally {
      await this.disk.discard(copy.folder);
    }
  }

  public async verdict({ script, worktree }: GateInput): Promise<GateVerdict> {
    const file = await this.disk.read({ worktree, path: script.path });
    const content =
      file.kind === "found" ? file.content : this.contentLeftOf(script);
    if (content === null) {
      return { kind: "changed", content: null };
    }
    const verdict = await this.trust.frozenVerdict({ script, content });
    return verdict.kind === "changed" ? { kind: "changed", content } : verdict;
  }

  private contentLeftOf({ level, content }: FrozenScript): string | null {
    return level === "organisation" ? content : null;
  }
}
