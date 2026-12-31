import { Injectable } from "@nestjs/common";
import type { FoundSecret } from "@repo/core/modules/flow-secret/flow-secret.service";
import {
  type OpenedFile,
  OpenInService,
} from "@repo/core/modules/open-in/open-in.service";
import type { AnswerToolQuestionProps } from "@repo/core/modules/tool/commands/answer-tool-question/answer-tool-question.command";
import type { AnswerToolQuestionResponseDto } from "@repo/core/modules/tool/commands/answer-tool-question/answer-tool-question.response.dto";
import type { RunToolResponseDto } from "@repo/core/modules/tool/commands/run-tool/run-tool.response.dto";
import { ToolApprovalDomainService } from "@repo/core/modules/tool/domain/services/tool-approval/tool-approval.domain-service";
import type { ToolFlowCaller } from "@repo/core/modules/tool/domain/tool-call/tool-call.types";
import type {
  OfferedTool,
  ToolsCommittedAt,
  ToolsReadAt,
} from "@repo/core/modules/tool/domain/tool/tool.types";
import type { TriggerAnswer } from "@repo/core/modules/tool/domain/tool/trigger-tool.types";
import type { ToolCallChangeResponseDto } from "@repo/core/modules/tool/mappers/tool-call.response.dto";
import type { ToolQuestionsResponseDto } from "@repo/core/modules/tool/mappers/tool-question.response.dto";
import type { GetToolResponseDto } from "@repo/core/modules/tool/queries/get-tool/get-tool.response.dto";
import type { ListLastToolCallsResponseDto } from "@repo/core/modules/tool/queries/list-last-tool-calls/list-last-tool-calls.response.dto";
import type { ListToolCallsResponseDto } from "@repo/core/modules/tool/queries/list-tool-calls/list-tool-calls.response.dto";
import type { ListToolFilesResponseDto } from "@repo/core/modules/tool/queries/list-tool-files/list-tool-files.response.dto";
import type { ListToolGroupsResponseDto } from "@repo/core/modules/tool/queries/list-tool-groups/list-tool-groups.response.dto";
import {
  type NotificationCall,
  ToolCallListService,
  type ToolCallsInput,
} from "@repo/core/modules/tool/services/tool-call-list/tool-call-list.service";
import {
  ToolCallWatchService,
  type WatchToolCallInput,
} from "@repo/core/modules/tool/services/tool-call-watch/tool-call-watch.service";
import {
  ownerOfStep,
  type RunToolInput,
  ToolCallService,
  type ToolCallsOwner,
  type ToolCallsStep,
} from "@repo/core/modules/tool/services/tool-call/tool-call.service";
import {
  ToolCatalogService,
  type ToolFileRef,
  type ToolRef,
  type WatchToolsOptions,
} from "@repo/core/modules/tool/services/tool-catalog/tool-catalog.service";
import {
  type ToolCommandAnswer,
  type ToolCommandInput,
  ToolCommandService,
} from "@repo/core/modules/tool/services/tool-command/tool-command.service";
import {
  type BesideConversationInput,
  ToolConversationService,
  type ToolOfConversation,
} from "@repo/core/modules/tool/services/tool-conversation/tool-conversation.service";
import { ToolDetailService } from "@repo/core/modules/tool/services/tool-detail/tool-detail.service";
import { ToolHoldService } from "@repo/core/modules/tool/services/tool-hold/tool-hold.service";
import {
  type LeaveToolsOutInput,
  ToolLeftOutService,
} from "@repo/core/modules/tool/services/tool-left-out/tool-left-out.service";
import {
  ToolNewService,
  type ToolTarget,
} from "@repo/core/modules/tool/services/tool-new/tool-new.service";
import {
  type NotifierTool,
  type TellToolInput,
  type ToldTool,
  ToolNotifierService,
} from "@repo/core/modules/tool/services/tool-notifier/tool-notifier.service";
import { ToolOfferService } from "@repo/core/modules/tool/services/tool-offer/tool-offer.service";
import {
  type AskedConfirm,
  type OpenFlowQuestion,
  ToolQuestionDeskService,
} from "@repo/core/modules/tool/services/tool-question-desk/tool-question-desk.service";
import {
  type ShownTool,
  type StartToolsInput,
  type ToolStartQuestion,
  ToolStartService,
} from "@repo/core/modules/tool/services/tool-start/tool-start.service";
import {
  type TaskLabelsTeller,
  type TaskTeller,
  ToolTaskService,
} from "@repo/core/modules/tool/services/tool-task/tool-task.service";
import {
  type ReadTriggerInput,
  ToolTriggerService,
  type TriggerTool,
  type TriggerToolRef,
} from "@repo/core/modules/tool/services/tool-trigger/tool-trigger.service";
import {
  type OfferedToolsIn,
  ToolTrustService,
} from "@repo/core/modules/tool/services/tool-trust/tool-trust.service";

export { ToolCommandDomainService } from "@repo/core/modules/tool/domain/services/tool-command/tool-command.domain-service";
export { TOOL_GUIDE } from "@repo/core/modules/tool/domain/tool/tool-guide.catalog";
export type { ToolTarget } from "@repo/core/modules/tool/services/tool-new/tool-new.service";
export {
  type ToolCallRules,
  type ToolFlowCaller,
  type ToolGiven,
  USUAL_RULES,
} from "@repo/core/modules/tool/domain/tool-call/tool-call.types";

export interface ToolSecretUse {
  name: string;
  secrets: string[];
}

export type { ToolCallDetailResponseDto } from "@repo/core/modules/tool/mappers/tool-call.response.dto";
export {
  TOOL_COMMAND_CODES,
  type ToolCommandAnswer,
} from "@repo/core/modules/tool/services/tool-command/tool-command.service";
export type {
  FoundEvent,
  TriggerAnswer,
  TriggerNotRun,
} from "@repo/core/modules/tool/domain/tool/trigger-tool.types";
export type {
  ReadTriggerInput,
  TriggerTool,
  TriggerToolRef,
} from "@repo/core/modules/tool/services/tool-trigger/tool-trigger.service";
export type { NotificationCall } from "@repo/core/modules/tool/services/tool-call-list/tool-call-list.service";
export {
  CAN_REPLY_INPUT,
  CHOICE_OUTPUT,
  CHOICES_INPUT,
  type NotifierTool,
  REPLY_OUTPUT,
  type ToolCallEnded,
} from "@repo/core/modules/tool/services/tool-notifier/tool-notifier.service";
export type {
  AskedConfirm,
  OpenFlowQuestion,
} from "@repo/core/modules/tool/services/tool-question-desk/tool-question-desk.service";
export { TOOL_CONFIRMS } from "@repo/core/modules/tool/domain/tool/tool.types";
export { AUTHORS_WAIT_MS } from "@repo/core/modules/tool/services/tool-start/tool-start.service";
export type { OfferedTool } from "@repo/core/modules/tool/domain/tool/tool.types";
export type {
  ShownTool,
  StartToolsInput,
  ToolStartQuestion,
} from "@repo/core/modules/tool/services/tool-start/tool-start.service";

@Injectable()
export class ToolService {
  public constructor(
    private readonly catalog: ToolCatalogService,
    private readonly details: ToolDetailService,
    private readonly openIn: OpenInService,
    private readonly offers: ToolOfferService,
    private readonly caller: ToolCallService,
    private readonly followed: ToolCallWatchService,
    private readonly listed: ToolCallListService,
    private readonly approvals: ToolApprovalDomainService,
    private readonly starts: ToolStartService,
    private readonly desk: ToolQuestionDeskService,
    private readonly outside: ToolLeftOutService,
    private readonly newTools: ToolNewService,
    private readonly holds: ToolHoldService,
    private readonly tasks: ToolTaskService,
    private readonly conversations: ToolConversationService,
    private readonly trusted: ToolTrustService,
    private readonly commands: ToolCommandService,
    private readonly notifiers: ToolNotifierService,
    private readonly triggers: ToolTriggerService,
  ) {}

  public projectAt(input: ToolsReadAt): Promise<OfferedTool[]> {
    return this.offers.projectAt(input);
  }

  public committedAt(input: ToolsCommittedAt): Promise<OfferedTool[] | null> {
    return this.offers.committedAt(input);
  }

  public personal(): Promise<OfferedTool[]> {
    return this.offers.personal();
  }

  public merged(tools: readonly (readonly OfferedTool[])[]): OfferedTool[] {
    return this.offers.merged(tools);
  }

  public changedBetween(
    before: readonly OfferedTool[],
    after: readonly OfferedTool[],
  ): Set<string> {
    return this.offers.changedBetween(before, after);
  }

  public startQuestions(input: StartToolsInput): Promise<ToolStartQuestion[]> {
    return this.starts.questionsOf(input);
  }

  public trustShown(
    input: StartToolsInput,
    shown: readonly ShownTool[],
  ): Promise<number> {
    return this.starts.approve(input, shown);
  }

  public untrustedIn(input: OfferedToolsIn): Promise<OfferedTool[]> {
    return this.trusted.untrustedIn(input);
  }

  public startSecrets(input: StartToolsInput): Promise<FoundSecret[]> {
    return this.starts.secretsOf(input);
  }

  public groups(): Promise<ListToolGroupsResponseDto> {
    return this.catalog.groups();
  }

  public get(ref: BesideConversationInput): Promise<GetToolResponseDto | null> {
    return this.details.get(ref);
  }

  public newTargetOf(ref: ToolRef): Promise<ToolTarget> {
    return this.newTools.newTargetOf(ref);
  }

  public changeTargetOf(ref: ToolRef): Promise<ToolTarget> {
    return this.newTools.changeTargetOf(ref);
  }

  public files(repoId: string): Promise<ListToolFilesResponseDto> {
    return this.details.files(repoId);
  }

  public async secretUses(): Promise<ToolSecretUse[]> {
    const tools = await this.catalog.every();
    return tools.map(({ name, header }) => ({ name, secrets: header.secrets }));
  }

  public watchCatalog(
    options: WatchToolsOptions,
  ): AsyncGenerator<Record<string, never>> {
    return this.catalog.watch(options);
  }

  public async showFile(
    ref: ToolFileRef,
    program: "editor" | "file-manager",
  ): Promise<OpenedFile> {
    const path = await this.catalog.pathOf(ref);
    return program === "editor"
      ? this.openIn.openInEditor({ path })
      : this.openIn.reveal(path);
  }

  public remove(ref: ToolFileRef): Promise<void> {
    return this.catalog.remove(ref);
  }

  public run(input: RunToolInput): Promise<RunToolResponseDto> {
    return this.caller.run(input);
  }

  public command(input: ToolCommandInput): Promise<ToolCommandAnswer> {
    return this.commands.answer(input);
  }

  public stepBegan(
    step: Pick<ToolFlowCaller, "runId" | "attempt"> & { seq: number },
  ): Promise<boolean> {
    return this.caller.stepBegan(step);
  }

  public stop(callId: string): Promise<void> {
    return this.caller.stop(callId);
  }

  public stopAllOf(owner: ToolCallsOwner): Promise<boolean> {
    return this.caller.stopAllOf(owner);
  }

  public stepEnded(step: ToolCallsStep): Promise<boolean> {
    return this.caller.stopAllOf(ownerOfStep(step));
  }

  public tellTasksWith(teller: TaskTeller): void {
    this.tasks.tellTasksWith(teller);
  }

  public tellLabelsWith(labelsOf: TaskLabelsTeller): void {
    this.tasks.tellLabelsWith(labelsOf);
  }

  public tellConversationsWith(toolOf: ToolOfConversation): void {
    this.conversations.tellConversationsWith(toolOf);
  }

  public forgetAnswersIn(root: string): void {
    this.holds.forgetRoot(root);
  }

  public leaveOut(input: LeaveToolsOutInput): Promise<void> {
    return this.outside.leaveOut(input);
  }

  public answer(
    props: AnswerToolQuestionProps,
  ): Promise<AnswerToolQuestionResponseDto> {
    return this.desk.answer(props);
  }

  public watchQuestions(
    options: WatchToolsOptions,
  ): AsyncGenerator<ToolQuestionsResponseDto> {
    return this.desk.watch(options);
  }

  public flowQuestions(): OpenFlowQuestion[] {
    return this.desk.flowQuestions();
  }

  public confirmAsked(questionId: string): AskedConfirm | null {
    return this.desk.confirmAsked(questionId);
  }

  public tasksAskedByAFlow(): Set<string> {
    return this.desk.tasksAskedByAFlow();
  }

  public taskCalls(taskId: string): Promise<ListToolCallsResponseDto> {
    return this.listed.taskCalls(taskId);
  }

  public watchTaskCalls(
    taskId: string,
    options: WatchToolsOptions,
  ): AsyncGenerator<Record<string, never>> {
    return this.followed.watchTaskCalls(taskId, options);
  }

  public watchCall(
    input: WatchToolCallInput,
    options: WatchToolsOptions,
  ): AsyncGenerator<ToolCallChangeResponseDto> {
    return this.followed.watchCall(input, options);
  }

  public watchCalls(
    options: WatchToolsOptions,
  ): AsyncGenerator<Record<string, never>> {
    return this.followed.watchCalls(options);
  }

  public isAnyCallRunning(): boolean {
    return this.followed.isAnyRunning();
  }

  public calls(input: ToolCallsInput): Promise<ListToolCallsResponseDto> {
    return this.listed.calls(input);
  }

  public lastCalls(): Promise<ListLastToolCallsResponseDto> {
    return this.listed.lastCalls();
  }

  public notifierTools(): Promise<NotifierTool[]> {
    return this.notifiers.all();
  }

  public notifierTool(name: string): Promise<NotifierTool | null> {
    return this.notifiers.named(name);
  }

  public trustNotifier(name: string, fingerprint: string): Promise<boolean> {
    return this.notifiers.trustShown(name, fingerprint);
  }

  public tell(input: TellToolInput): Promise<ToldTool | null> {
    return this.notifiers.tell(input);
  }

  public lastNotificationCalls(): Promise<Map<string, NotificationCall>> {
    return this.notifiers.lastSent();
  }

  public notificationCalls(
    name: string,
    limit: number,
  ): Promise<NotificationCall[]> {
    return this.notifiers.sent(name, limit);
  }

  public triggerTools(): Promise<TriggerTool[]> {
    return this.triggers.all();
  }

  public triggerTool(ref: TriggerToolRef): Promise<TriggerTool | null> {
    return this.triggers.named(ref);
  }

  public trustTrigger(
    ref: TriggerToolRef,
    fingerprint: string,
  ): Promise<boolean> {
    return this.triggers.trustShown(ref, fingerprint);
  }

  public readTrigger(input: ReadTriggerInput): Promise<TriggerAnswer> {
    return this.triggers.read(input);
  }

  public trustedNameOf(script: string): string | null {
    return this.approvals.nameOf(script);
  }
}
