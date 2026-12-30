import { Injectable, type OnModuleDestroy } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import { FlowAskClosedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-ask-closed.event";
import { FlowAskOpenedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-ask-opened.event";
import { FlowRunStoppedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-stopped.event";
import {
  FlowService,
  type OpenAskView,
} from "@repo/core/modules/flow/flow.service";
import {
  ProcessService,
  type StartedProcess,
} from "@repo/core/modules/process/process.service";
import { ScriptInterpreterDomainService } from "@repo/core/modules/script/domain/services/script-interpreter/script-interpreter.domain-service";
import { FrozenScriptGateService } from "@repo/core/modules/script/services/frozen-script-gate/frozen-script-gate.service";
import type { AnswerAcceptance } from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";
import { SessionService } from "@repo/core/modules/session/session.service";
import { TaskStateChangedEvent } from "@repo/core/modules/task/domain/task/task-state-changed.event";
import { TaskService } from "@repo/core/modules/task/task.service";
import {
  WorktreeService,
  type WorktreeSettled,
} from "@repo/core/modules/worktree/worktree.service";
import { z } from "zod";

export const NOTIFY_GRACE_MS = 10_000;

export const ASK_ID_VARIABLE = "VERDIKT_ASK_ID";

export const INVALID_ANSWER =
  "Send the answer as JSON with ask and choice, as verdikt flow answer does.";

export const UNKNOWN_ASK = "This question does not exist.";

export const OTHER_ASK =
  "This script can only answer the question it was started for:";

export const ANSWERED_ASK = "This ask is already answered.";

export const UNKNOWN_CHOICE = "This choice is not one the ask offers.";

type NotifyEvent =
  | FlowAskOpenedEvent
  | FlowAskClosedEvent
  | FlowRunStoppedEvent
  | TaskStateChangedEvent;

type Ask = FlowAskOpenedEvent["props"];

interface LiveNotify {
  runId: string;
  taskId: string;
  answered: boolean;
}

interface PlayedNotify {
  live: LiveNotify;
  cwd: string;
  env: Record<string, string>;
}

const answerSchema = z.object({
  ask: z.string(),
  choice: z.string().trim().min(1),
  by: z.string().trim().min(1).nullable(),
  via: z.string().trim().min(1).nullable(),
  note: z.string().trim().min(1).nullable(),
});

function parsed(text: string): unknown {
  try {
    const value: unknown = JSON.parse(text);
    return value;
  } catch {
    return null;
  }
}

function unknownAsk(open: readonly OpenAskView[]): string {
  if (open.length === 0) {
    return `${UNKNOWN_ASK} No question is open.`;
  }
  const lines = open.map(({ askId, question }) =>
    `  ${askId}  ${question.trim().split("\n")[0] ?? ""}`.trimEnd(),
  );
  return [`${UNKNOWN_ASK} Open questions:`, ...lines].join("\n");
}

@EventsHandler(
  FlowAskOpenedEvent,
  FlowAskClosedEvent,
  FlowRunStoppedEvent,
  TaskStateChangedEvent,
)
@Injectable()
export class NotifyScriptService
  implements IEventHandler<NotifyEvent>, OnModuleDestroy
{
  private readonly live = new Map<string, LiveNotify>();
  private readonly processIds = new Map<string, string>();
  private readonly waits = new Map<string, AbortController>();
  private readonly lingering = new Map<string, NodeJS.Timeout>();

  public constructor(
    private readonly flows: FlowService,
    private readonly worktrees: WorktreeService,
    private readonly gate: FrozenScriptGateService,
    private readonly secrets: FlowSecretService,
    private readonly sessions: SessionService,
    private readonly processes: ProcessService,
    private readonly interpreters: ScriptInterpreterDomainService,
    private readonly tasks: TaskService,
  ) {}

  public async handle(event: NotifyEvent): Promise<void> {
    if (event instanceof FlowAskOpenedEvent) {
      const { runId, taskId, askId } = event.props;
      if (this.live.has(askId)) {
        return;
      }
      const live: LiveNotify = { runId, taskId, answered: false };
      this.live.set(askId, live);
      await this.launched(event.props, live);
      return;
    }
    if (event instanceof FlowAskClosedEvent) {
      await this.closed(event.props.askId);
      return;
    }
    if (event instanceof TaskStateChangedEvent) {
      if (event.state === "off") {
        await this.stopped(event.taskId);
      } else {
        await this.flows.openAsksAgain(event.taskId);
      }
      return;
    }
    const { runId } = event.props;
    await Promise.all(
      [...this.live].flatMap(([askId, live]) =>
        live.runId === runId ? [this.closed(askId)] : [],
      ),
    );
  }

  public onModuleDestroy(): void {
    for (const timer of this.lingering.values()) {
      clearTimeout(timer);
    }
    this.lingering.clear();
  }

  private async stopped(taskId: string): Promise<void> {
    const asks = [...this.live].flatMap(([askId, live]) =>
      live.taskId === taskId ? [askId] : [],
    );
    await Promise.all(
      asks.map(async (askId) => {
        this.live.delete(askId);
        this.waits.get(askId)?.abort();
        await this.reaped(askId);
      }),
    );
  }

  private isLive(askId: string, live: LiveNotify): boolean {
    return this.live.get(askId) === live;
  }

  private async failed(ask: Ask, live: LiveNotify): Promise<void> {
    if (!this.isLive(ask.askId, live)) {
      return;
    }
    this.live.delete(ask.askId);
    await this.flows.notifyFailed({ runId: ask.runId, seq: ask.seq });
  }

  private async settled(ask: Ask): Promise<WorktreeSettled | null> {
    const drop = new AbortController();
    this.waits.set(ask.askId, drop);
    try {
      return await this.worktrees.settled(ask.taskId, drop.signal);
    } finally {
      if (this.waits.get(ask.askId) === drop) {
        this.waits.delete(ask.askId);
      }
    }
  }

  private async launched(ask: Ask, live: LiveNotify): Promise<void> {
    const { askId, script } = ask;
    const settled = await this.settled(ask);
    if (settled === null || !this.isLive(askId, live)) {
      return;
    }
    if ((await this.tasks.stateOf(ask.taskId)) === "off") {
      this.live.delete(askId);
      return;
    }
    if (settled.kind === "failed") {
      await this.failed(ask, live);
      return;
    }
    const { place } = settled;
    const verdict = await this.gate.verdictIn({
      script,
      place: place.path,
      secrets: ask.secrets,
    });
    const secret = await this.secrets.environmentFor({
      from: { taskId: ask.taskId },
      flow: ask.flow,
      names: ask.secrets,
    });
    if (!this.isLive(askId, live)) {
      return;
    }
    if (verdict.kind !== "open" || secret.missing.length > 0) {
      await this.failed(ask, live);
      return;
    }
    const channel = await this.sessions.commandChannel({
      step: null,
      declared: [],
      onOutput: () => undefined,
      onAnswer: (text) => this.answered(ask, { live, text }),
      onTool: null,
    });
    try {
      await this.played(ask, {
        live,
        cwd: place.path,
        env: { ...secret.env, ...channel.env, [ASK_ID_VARIABLE]: askId },
      });
    } finally {
      channel.close();
      if ((this.live.get(askId) ?? live) === live) {
        this.processIds.delete(askId);
        clearTimeout(this.lingering.get(askId));
        this.lingering.delete(askId);
        this.live.delete(askId);
      }
    }
  }

  private async played(
    ask: Ask,
    { live, cwd, env }: PlayedNotify,
  ): Promise<void> {
    const { askId } = ask;
    if (!this.isLive(askId, live)) {
      return;
    }
    await this.gate.fromCopy(ask.script, async (path) => {
      const started = await this.started(ask, { cwd, env, path }).catch(
        async (error: unknown) => {
          await this.failed(ask, live);
          throw error;
        },
      );
      this.processIds.set(askId, started.id);
      if (!this.isLive(askId, live)) {
        await this.reaped(askId);
      }
      const exit = await started.exited;
      if (exit.code !== 0 && !live.answered) {
        await this.failed(ask, live);
      }
    });
  }

  private async started(
    { askId, script, input }: Ask,
    { cwd, env, path }: Omit<PlayedNotify, "live"> & { path: string },
  ): Promise<StartedProcess> {
    const { command, args } = this.interpreters.interpreterOf({
      content: script.content,
      path,
    });
    return this.processes.start({
      owner: { kind: "flow-notify", id: askId },
      command,
      args,
      cwd,
      env,
      afterExit: "reap",
      input: JSON.stringify(input),
      onOutput: () => undefined,
    });
  }

  private async reaped(askId: string): Promise<void> {
    clearTimeout(this.lingering.get(askId));
    this.lingering.delete(askId);
    const processId = this.processIds.get(askId) ?? null;
    this.processIds.delete(askId);
    if (processId !== null) {
      await this.processes.reap(processId, NOTIFY_GRACE_MS);
    }
  }

  private async refused(askId: string, live: LiveNotify): Promise<void> {
    live.answered = false;
    if (!this.isLive(askId, live)) {
      await this.reaped(askId);
    }
  }

  private async closed(askId: string): Promise<void> {
    const live = this.live.get(askId) ?? null;
    this.live.delete(askId);
    this.waits.get(askId)?.abort();
    if (live === null) {
      return;
    }
    if (!live.answered) {
      await this.reaped(askId);
      return;
    }
    if (this.processIds.has(askId)) {
      this.lingering.set(
        askId,
        setTimeout(() => void this.reaped(askId), NOTIFY_GRACE_MS),
      );
    }
  }

  private async answered(
    ask: Ask,
    { live, text }: { live: LiveNotify; text: string },
  ): Promise<AnswerAcceptance> {
    const { runId, seq, askId, script } = ask;
    const answer = answerSchema.safeParse(parsed(text));
    if (!answer.success) {
      return { accepted: false, refusal: INVALID_ANSWER, reason: "invalid" };
    }
    if (answer.data.ask !== askId) {
      const open = await this.flows.openAsks(ask.taskId);
      const refusal = open.some((one) => one.askId === answer.data.ask)
        ? `${OTHER_ASK} ${askId}`
        : unknownAsk(open);
      return { accepted: false, refusal, reason: "invalid" };
    }
    const { choice, by, via, note } = answer.data;
    live.answered = true;
    const relayed = await this.flows
      .relayAnswer({
        runId,
        seq,
        choice,
        answerer: { kind: "script", by, via, note, script: script.path },
      })
      .catch(async (error: unknown) => {
        await this.refused(askId, live);
        throw error;
      });
    if (relayed === "answered") {
      return { accepted: true, refusal: null };
    }
    await this.refused(askId, live);
    return relayed === "closed"
      ? { accepted: false, refusal: ANSWERED_ASK, reason: "closed" }
      : { accepted: false, refusal: UNKNOWN_CHOICE, reason: "invalid" };
  }
}
