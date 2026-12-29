import { join } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import {
  TOOL_DISK_PORT,
  type ToolDiskPort,
} from "@repo/core/modules/tool/adapters/tool-disk/tool-disk.port";
import { ToolApprovalDomainService } from "@repo/core/modules/tool/domain/services/tool-approval/tool-approval.domain-service";
import {
  type ToolCallOutput,
  type ToolCallStatus,
  type ToolGiven,
  USUAL_RULES,
} from "@repo/core/modules/tool/domain/tool-call/tool-call.types";
import type {
  ReadTool,
  ToolInput,
} from "@repo/core/modules/tool/domain/tool/tool.types";
import type { ToolCallDetailResponseDto } from "@repo/core/modules/tool/mappers/tool-call.response.dto";
import {
  type NotificationCall,
  ToolCallListService,
} from "@repo/core/modules/tool/services/tool-call-list/tool-call-list.service";
import { ToolCallWatchService } from "@repo/core/modules/tool/services/tool-call-watch/tool-call-watch.service";
import { ToolCallService } from "@repo/core/modules/tool/services/tool-call/tool-call.service";
import {
  type PlacedTool,
  ToolCatalogService,
} from "@repo/core/modules/tool/services/tool-catalog/tool-catalog.service";
import {
  ToolFolderReadService,
  TOOLS_FOLDER,
} from "@repo/core/modules/tool/services/tool-folder-read/tool-folder-read.service";
import { ToolTrustService } from "@repo/core/modules/tool/services/tool-trust/tool-trust.service";
import {
  TrustService,
  type TrustState,
} from "@repo/core/modules/trust/trust.service";

export const CHOICE_OUTPUT = "choice";
export const REPLY_OUTPUT = "reply";
export const CHOICES_INPUT = "choices";
export const CAN_REPLY_INPUT = "can_reply";

export interface NotifierTool {
  name: string;
  description: string | null;
  inputs: ToolInput[];
  secrets: string[];
  fingerprint: string;
  trust: TrustState;
  problem: string | null;
  canChoose: boolean;
  canReply: boolean;
}

export interface TellToolInput {
  name: string;
  event: string;
  given: ToolGiven;
  waits: boolean;
}

export interface ToldTool {
  callId: string;
  ended: Promise<ToolCallEnded>;
}

export interface ToolCallEnded {
  status: ToolCallStatus;
  isStopped: boolean;
  failure: string | null;
  outputs: ToolCallOutput[];
}

@Injectable()
export class ToolNotifierService {
  public constructor(
    @Inject(TOOL_DISK_PORT) private readonly disk: ToolDiskPort,
    private readonly folders: ToolFolderReadService,
    private readonly approvals: ToolApprovalDomainService,
    private readonly trusts: TrustService,
    private readonly catalog: ToolCatalogService,
    private readonly trust: ToolTrustService,
    private readonly calls: ToolCallService,
    private readonly watch: ToolCallWatchService,
    private readonly listed: ToolCallListService,
  ) {}

  public all(): Promise<NotifierTool[]> {
    return this.found(() => true);
  }

  public async named(name: string): Promise<NotifierTool | null> {
    const [tool = null] = await this.found((one) => one.name === name);
    return tool;
  }

  public async trustShown(name: string, fingerprint: string): Promise<boolean> {
    const placed = await this.placed(name);
    if (placed?.tool.fingerprint !== fingerprint) {
      return false;
    }
    await this.trust.approve(placed);
    return true;
  }

  public async tell({
    name,
    event,
    given,
    waits,
  }: TellToolInput): Promise<ToldTool | null> {
    const started = await this.calls.run({
      repoId: null,
      name,
      worktree: null,
      given,
      shown: null,
      caller: { kind: "notification", event },
      rules: USUAL_RULES,
      trusts: false,
      hasNoTimeLimit: waits,
    });
    return started.kind === "started"
      ? { callId: started.callId, ended: this.endOf(started.callId) }
      : null;
  }

  public lastSent(): Promise<Map<string, NotificationCall>> {
    return this.listed.lastNotificationCalls();
  }

  public sent(name: string, limit: number): Promise<NotificationCall[]> {
    return this.listed.notificationCalls(name, limit);
  }

  private async found(
    isWanted: (tool: ReadTool) => boolean,
  ): Promise<NotifierTool[]> {
    const root = this.disk.home();
    const tools = (await this.folders.read(join(root, TOOLS_FOLDER))).filter(
      (tool) => tool.header.notifier && isWanted(tool),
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
    return tools.map((tool) =>
      this.shownOf(
        tool,
        states.get(this.approvals.scriptOf(tool.name)) ?? "new",
      ),
    );
  }

  private shownOf(
    { name, header, fingerprint, problem }: ReadTool,
    trust: TrustState,
  ): NotifierTool {
    const { description, inputs, outputs, secrets } = header;
    return {
      name,
      description,
      inputs,
      secrets,
      fingerprint,
      trust,
      problem: problem?.reason ?? null,
      canChoose:
        this.gives(outputs, CHOICE_OUTPUT) &&
        inputs.some(({ name: input, many }) => input === CHOICES_INPUT && many),
      canReply:
        this.gives(outputs, REPLY_OUTPUT) &&
        inputs.some(
          ({ name: input, type }) =>
            input === CAN_REPLY_INPUT && type === "switch",
        ),
    };
  }

  private placed(name: string): Promise<PlacedTool | null> {
    return this.catalog.toRun({ repoId: null, name, worktree: null });
  }

  private gives(outputs: readonly { name: string }[], wanted: string): boolean {
    return outputs.some(({ name }) => name === wanted);
  }

  private async endOf(callId: string): Promise<ToolCallEnded> {
    let last: ToolCallDetailResponseDto | null = null;
    for await (const { call } of this.watch.watchCall(
      { callId, after: 0 },
      {},
    )) {
      last = call ?? last;
    }
    return {
      status: last?.status ?? "failed",
      isStopped: last?.ending === "stopped" || last?.ending === "interrupted",
      failure: last?.failure ?? null,
      outputs: last?.outputs ?? [],
    };
  }
}
