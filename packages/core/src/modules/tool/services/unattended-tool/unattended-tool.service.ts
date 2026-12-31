import { join } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import {
  TOOL_DISK_PORT,
  type ToolDiskPort,
} from "@repo/core/modules/tool/adapters/tool-disk/tool-disk.port";
import { ToolApprovalDomainService } from "@repo/core/modules/tool/domain/services/tool-approval/tool-approval.domain-service";
import {
  type ToolCallEnding,
  type ToolCallOutput,
  type ToolCallStatus,
  type ToolCaller,
  type ToolGiven,
  USUAL_RULES,
} from "@repo/core/modules/tool/domain/tool-call/tool-call.types";
import type {
  ReadTool,
  ToolInput,
  ToolOutput,
  ToolValues,
} from "@repo/core/modules/tool/domain/tool/tool.types";
import type { ToolCallDetailResponseDto } from "@repo/core/modules/tool/mappers/tool-call.response.dto";
import { ToolCallWatchService } from "@repo/core/modules/tool/services/tool-call-watch/tool-call-watch.service";
import { ToolCallService } from "@repo/core/modules/tool/services/tool-call/tool-call.service";
import { ToolCatalogService } from "@repo/core/modules/tool/services/tool-catalog/tool-catalog.service";
import {
  ToolFolderReadService,
  TOOLS_FOLDER,
} from "@repo/core/modules/tool/services/tool-folder-read/tool-folder-read.service";
import { ToolTrustService } from "@repo/core/modules/tool/services/tool-trust/tool-trust.service";
import {
  TrustService,
  type TrustState,
} from "@repo/core/modules/trust/trust.service";

export type UnattendedUse = keyof Pick<ToolValues, "notifier" | "trigger">;

export interface UnattendedTool {
  name: string;
  description: string | null;
  inputs: ToolInput[];
  outputs: ToolOutput[];
  secrets: string[];
  fingerprint: string;
  trust: TrustState;
  problem: string | null;
}

export interface RunUnattendedInput {
  name: string;
  given: ToolGiven;
  caller: ToolCaller;
  hasNoTimeLimit: boolean;
}

export interface UnattendedCall {
  callId: string;
  ended: Promise<UnattendedCallEnded>;
}

export interface UnattendedCallEnded {
  status: ToolCallStatus;
  ending: ToolCallEnding | null;
  exitCode: number | null;
  failure: string | null;
  outputs: ToolCallOutput[];
}

@Injectable()
export class UnattendedToolService {
  public constructor(
    @Inject(TOOL_DISK_PORT) private readonly disk: ToolDiskPort,
    private readonly folders: ToolFolderReadService,
    private readonly approvals: ToolApprovalDomainService,
    private readonly trusts: TrustService,
    private readonly catalog: ToolCatalogService,
    private readonly trust: ToolTrustService,
    private readonly calls: ToolCallService,
    private readonly watch: ToolCallWatchService,
  ) {}

  public all(use: UnattendedUse): Promise<UnattendedTool[]> {
    return this.found(({ header }) => header[use]);
  }

  public async named(
    use: UnattendedUse,
    name: string,
  ): Promise<UnattendedTool | null> {
    const [tool = null] = await this.found(
      (one) => one.header[use] && one.name === name,
    );
    return tool;
  }

  public async trustShown(name: string, fingerprint: string): Promise<boolean> {
    const placed = await this.catalog.toRun({
      repoId: null,
      name,
      worktree: null,
    });
    if (placed?.tool.fingerprint !== fingerprint) {
      return false;
    }
    await this.trust.approve(placed);
    return true;
  }

  public async run({
    name,
    given,
    caller,
    hasNoTimeLimit,
  }: RunUnattendedInput): Promise<UnattendedCall | null> {
    const started = await this.calls.run({
      repoId: null,
      name,
      worktree: null,
      given,
      shown: null,
      caller,
      rules: USUAL_RULES,
      trusts: false,
      hasNoTimeLimit,
    });
    return started.kind === "started"
      ? { callId: started.callId, ended: this.endOf(started.callId) }
      : null;
  }

  private async found(
    isWanted: (tool: ReadTool) => boolean,
  ): Promise<UnattendedTool[]> {
    const root = this.disk.home();
    const tools = (await this.folders.read(join(root, TOOLS_FOLDER))).filter(
      isWanted,
    );
    if (tools.length === 0) {
      return [];
    }
    const states = await this.trusts.statesOf({
      root,
      scripts: tools.map(({ name, fingerprint }) => ({
        script: this.approvals.scriptOf(name),
        fingerprint,
      })),
    });
    return tools.map(({ name, header, fingerprint, problem }) => ({
      name,
      description: header.description,
      inputs: header.inputs,
      outputs: header.outputs,
      secrets: header.secrets,
      fingerprint,
      trust: states.get(this.approvals.scriptOf(name)) ?? "new",
      problem: problem?.reason ?? null,
    }));
  }

  private async endOf(callId: string): Promise<UnattendedCallEnded> {
    let last: ToolCallDetailResponseDto | null = null;
    for await (const { call } of this.watch.watchCall(
      { callId, after: 0 },
      {},
    )) {
      last = call ?? last;
    }
    return {
      status: last?.status ?? "failed",
      ending: last?.ending ?? null,
      exitCode: last?.exitCode ?? null,
      failure: last?.failure ?? null,
      outputs: last?.outputs ?? [],
    };
  }
}
