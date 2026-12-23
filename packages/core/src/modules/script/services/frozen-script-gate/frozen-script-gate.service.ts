import { join } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import type { FrozenScript } from "@repo/core/modules/flow/flow.service";
import { OrganisationPluginService } from "@repo/core/modules/organisation-plugin/organisation-plugin.service";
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

const PLUGIN_LEFT =
  "The script of this step is in the organisation plugin, which this device does not have now. Connect to the organisation, then retry the step.";

const SCRIPT_LEFT =
  "The organisation plugin no longer has the script of this step. Put the script back in the plugin, then retry the step.";

export type GateVerdict =
  | { kind: "open" }
  | { kind: "changed"; content: string | null; failure: string | null }
  | { kind: "untrusted"; question: TrustQuestion };

@Injectable()
export class FrozenScriptGateService {
  public constructor(
    @Inject(SCRIPT_DISK_PORT) private readonly disk: ScriptDiskPort,
    private readonly trust: TrustService,
    private readonly plugins: OrganisationPluginService,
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
    if (file.kind !== "found") {
      return {
        kind: "changed",
        content: null,
        failure:
          script.level === "organisation" ? await this.leavingOf(script) : null,
      };
    }
    const verdict = await this.trust.frozenVerdict({
      script,
      content: file.content,
    });
    return verdict.kind === "changed"
      ? { kind: "changed", content: file.content, failure: null }
      : verdict;
  }

  private async leavingOf({ root }: FrozenScript): Promise<string> {
    const plugin = await this.plugins.currentFolder();
    return plugin?.path === root ? SCRIPT_LEFT : PLUGIN_LEFT;
  }
}
