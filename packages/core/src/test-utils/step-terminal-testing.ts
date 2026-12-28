import { ClaudeModelNotListedException } from "@repo/core/modules/claude-code/adapters/claude-code/claude-code.port";
import { ApproveStepCommand } from "@repo/core/modules/flow/commands/approve-step/approve-step.command";
import { RestartRunCommand } from "@repo/core/modules/flow/commands/restart-run/restart-run.command";
import { SkipStepCommand } from "@repo/core/modules/flow/commands/skip-step/skip-step.command";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { GetFlowRunQuery } from "@repo/core/modules/flow/queries/get-flow-run/get-flow-run.query";
import { FlowRunRecoveryService } from "@repo/core/modules/flow/services/flow-run-recovery/flow-run-recovery.service";
import { FakePtyRuntimeAdapter } from "@repo/core/modules/pty/adapters/pty-runtime/fake-pty-runtime.adapter";
import { PTY_PROCESS_LINK } from "@repo/core/modules/pty/adapters/pty-runtime/pty-process-link.port";
import { PTY_RUNTIME_PORT } from "@repo/core/modules/pty/adapters/pty-runtime/pty-runtime.port";
import { FakePtyScreenAdapter } from "@repo/core/modules/pty/adapters/pty-screen/fake-pty-screen.adapter";
import {
  type FakePty,
  FakePtyAdapter,
} from "@repo/core/modules/pty/adapters/pty/fake-pty.adapter";
import { CorePtyModule } from "@repo/core/modules/pty/pty.module";
import { CoreScriptModule } from "@repo/core/modules/script/script.module";
import { ScriptViewService } from "@repo/core/modules/script/services/script-view/script-view.service";
import { CONVERSATION_QUEUE_TIMINGS } from "@repo/core/modules/session/services/conversation-queue/conversation-queue.config";
import { TurnTaskCommand } from "@repo/core/modules/task/commands/turn-task/turn-task.command";
import type { SessionTypingTimings } from "@repo/core/modules/terminal/services/session-typing/session-typing.config";
import { CoreTerminalModule } from "@repo/core/modules/terminal/terminal.module";
import { TerminalService } from "@repo/core/modules/terminal/terminal.service";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { bootFlows, type FlowBed } from "@repo/core/test-utils/flow-testing";
import { expect, vi } from "vitest";

export interface StepTerminalBed extends FlowBed {
  ptys: FakePtyAdapter;
  runtime: FakePtyRuntimeAdapter;
  terminals: TerminalService;
  flows: FlowService;
  claudeAt: (index: number) => Promise<FakePty>;
  nextSessionOf: (sessionId: string) => Promise<string | null>;
  failureOf: (sessionId: string, seq: number) => Promise<string | null>;
  runOf: (taskId: string) => Promise<FlowRunAggregate | null>;
  recovered: (runId: string) => Promise<void>;
  spawnFails: (reason: string) => void;
  launchIs: (taskId: string, status: string) => Promise<string>;
  turnTask: (taskId: string, state: "on" | "off") => Promise<void>;
  answerStep: (
    answer: "approve" | "skip" | "restart",
    step: { runId: string; seq: number },
  ) => Promise<unknown>;
}

export function modelNotListed(): Error {
  return new ClaudeModelNotListedException("the model is not listed", {
    metadata: { agent: "Claude Code" },
  });
}

export async function bootStepTerminals({
  graceMs,
  idleMs,
  typing,
  overrides = [],
}: {
  graceMs: number;
  idleMs: number;
  typing?: Partial<SessionTypingTimings>;
  overrides?: { provide: symbol; useValue: unknown }[];
}): Promise<StepTerminalBed> {
  const ptys = new FakePtyAdapter();
  const runtime = new FakePtyRuntimeAdapter(
    ptys,
    new FakePtyScreenAdapter(),
    new FakeLoggerAdapter(),
  );
  const bed = await bootFlows({
    imports: [
      CorePtyModule,
      CoreScriptModule,
      CoreTerminalModule.forRoot({
        timings: { graceMs },
        ...(typing === undefined ? {} : { typing }),
      }),
    ],
    overrides: [
      { provide: PTY_RUNTIME_PORT, useValue: runtime },
      { provide: PTY_PROCESS_LINK, useValue: runtime },
      { provide: CONVERSATION_QUEUE_TIMINGS, useValue: { idleMs } },
      ...overrides,
    ],
  });
  return {
    ...bed,
    ptys,
    runtime,
    terminals: bed.module.get(TerminalService),
    flows: bed.module.get(FlowService, { strict: false }),
    claudeAt: (index) =>
      vi.waitFor(() => {
        const pty = ptys.spawned[index];
        if (pty === undefined) {
          throw new Error(`no claude ${String(index)} was started`);
        }
        return pty;
      }),
    nextSessionOf: async (sessionId) => {
      const run = await bed.queries.execute(new GetFlowRunQuery({ sessionId }));
      return run?.next?.kind === "session" ? run.next.sessionId : null;
    },
    failureOf: async (sessionId, seq) => {
      const runs = bed.module.get<symbol, FlowRunRepositoryPort>(
        FLOW_RUN_REPOSITORY,
        { strict: false },
      );
      const run = await runs.bySessionId(sessionId);
      return run?.stepAt(seq)?.failure ?? null;
    },
    runOf: async (taskId) => {
      const runs = bed.module.get<symbol, FlowRunRepositoryPort>(
        FLOW_RUN_REPOSITORY,
        { strict: false },
      );
      return (await runs.ofTasks([taskId]))[0] ?? null;
    },
    recovered: (runId) =>
      bed.module
        .get(FlowRunRecoveryService, { strict: false })
        .recovered(runId),
    spawnFails: (reason) => {
      ptys.spawnFailure = reason;
    },
    turnTask: (taskId, state) =>
      bed.commands.execute(new TurnTaskCommand({ taskId, state })),
    answerStep: (answer, { runId, seq }) => {
      if (answer === "restart") {
        return bed.commands.execute(
          new RestartRunCommand({ runId, index: 0, args: null }),
        );
      }
      return bed.commands.execute(
        answer === "skip"
          ? new SkipStepCommand({ runId, seq, to: null })
          : new ApproveStepCommand({ runId, seq }),
      );
    },
    launchIs: (taskId, status) =>
      vi.waitFor(async () => {
        const views = bed.module.get(ScriptViewService, { strict: false });
        const { state } = await views.view(taskId, "launch");
        expect(state.status).toBe(status);
        return state.question?.fingerprint ?? "";
      }),
  };
}
