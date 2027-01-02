import { Injectable } from "@nestjs/common";
import type {
  ToolCallOutput,
  ToolCallStatus,
  ToolGiven,
} from "@repo/core/modules/tool/domain/tool-call/tool-call.types";
import type { ToolInput } from "@repo/core/modules/tool/domain/tool/tool.types";
import {
  type NotificationCall,
  ToolCallListService,
} from "@repo/core/modules/tool/services/tool-call-list/tool-call-list.service";
import {
  type UnattendedCallEnded,
  type UnattendedTool,
  UnattendedToolService,
} from "@repo/core/modules/tool/services/unattended-tool/unattended-tool.service";
import type { TrustState } from "@repo/core/modules/trust/trust.service";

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
    private readonly unattended: UnattendedToolService,
    private readonly listed: ToolCallListService,
  ) {}

  public async all(): Promise<NotifierTool[]> {
    const tools = await this.unattended.all("notifier");
    return tools.map((tool) => this.shownOf(tool));
  }

  public async named(name: string): Promise<NotifierTool | null> {
    const tool = await this.unattended.named("notifier", name);
    return tool === null ? null : this.shownOf(tool);
  }

  public trustShown(name: string, fingerprint: string): Promise<boolean> {
    return this.unattended.trustShown(name, fingerprint);
  }

  public async tell({
    name,
    event,
    given,
    waits,
  }: TellToolInput): Promise<ToldTool | null> {
    const call = await this.unattended.run({
      name,
      given,
      caller: { kind: "notification", event },
      hasNoTimeLimit: waits,
    });
    return call === null
      ? null
      : { callId: call.callId, ended: this.endOf(call.ended) };
  }

  public lastSent(): Promise<Map<string, NotificationCall>> {
    return this.listed.lastNotificationCalls();
  }

  public sent(name: string, limit: number): Promise<NotificationCall[]> {
    return this.listed.notificationCalls(name, limit);
  }

  private shownOf({ outputs, ...tool }: UnattendedTool): NotifierTool {
    const { inputs } = tool;
    return {
      ...tool,
      canChoose:
        this.gives(outputs, CHOICE_OUTPUT) &&
        inputs.some(({ name, many }) => name === CHOICES_INPUT && many),
      canReply:
        this.gives(outputs, REPLY_OUTPUT) &&
        inputs.some(
          ({ name, type }) => name === CAN_REPLY_INPUT && type === "switch",
        ),
    };
  }

  private gives(outputs: readonly { name: string }[], wanted: string): boolean {
    return outputs.some(({ name }) => name === wanted);
  }

  private async endOf(
    ended: Promise<UnattendedCallEnded>,
  ): Promise<ToolCallEnded> {
    const { status, ending, failure, outputs } = await ended;
    return {
      status,
      isStopped: ending === "stopped" || ending === "interrupted",
      failure,
      outputs,
    };
  }
}
