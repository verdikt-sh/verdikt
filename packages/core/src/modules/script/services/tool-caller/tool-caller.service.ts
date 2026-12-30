import { setTimeout as sleep } from "node:timers/promises";

import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { LaunchWaitService } from "@repo/core/modules/script/services/launch-wait/launch-wait.service";
import {
  TOOL_CALLER_TIMINGS,
  type ToolCallerTimings,
} from "@repo/core/modules/script/services/tool-caller/tool-caller.config";
import {
  type OnToolArrival,
  type SessionCaller,
  SessionService,
  type ToolArrival,
  type ToolReply,
} from "@repo/core/modules/session/session.service";
import {
  TOOL_COMMAND_CODES,
  type ToolFlowCaller,
  ToolService,
} from "@repo/core/modules/tool/tool.service";
import {
  type WorktreePlace,
  WorktreeService,
} from "@repo/core/modules/worktree/worktree.service";

export type ScriptOfStep = Omit<ToolFlowCaller, "kind">;

type FoundPlace =
  | { place: WorktreePlace; reply: null }
  | { place: null; reply: ToolReply };

const RUN = "run";
const SESSION_ENDED = "This Verdikt session has ended.";
const LANE_GONE = "The worktree of this session is gone.";
const WORKTREE_FAILED =
  "The worktree of this task could not be created, so no tool can run in it.";
const STILL_PREPARING: FoundPlace = {
  place: null,
  reply: {
    code: TOOL_COMMAND_CODES.runs,
    out: "",
    err: "This task is still being prepared. Run the same command again in a moment.",
  },
};

function refused(err: string): FoundPlace {
  return {
    place: null,
    reply: { code: TOOL_COMMAND_CODES.failed, out: "", err },
  };
}

@Injectable()
export class ToolCallerService implements OnModuleInit {
  public constructor(
    private readonly sessions: SessionService,
    private readonly tools: ToolService,
    private readonly flows: FlowService,
    private readonly worktrees: WorktreeService,
    private readonly launches: LaunchWaitService,
    @Inject(TOOL_CALLER_TIMINGS) private readonly timings: ToolCallerTimings,
  ) {}

  public onModuleInit(): void {
    this.sessions.answerHooksWith({
      tool: (sessionId, arrival) => this.ofSession(sessionId, arrival),
    });
  }

  public ofScript(
    step: ScriptOfStep,
    { place, isOver }: { place: WorktreePlace; isOver: () => boolean },
  ): OnToolArrival {
    return ({ words, left }) =>
      this.tools.command({
        caller: { kind: "flow", ...step },
        place: { repoId: place.repoId, worktree: place.path },
        rulesOf: async (tool) => ({
          ...(await this.flows.stepToolRulesOf(step.runId, tool)),
          stepConfirms: null,
        }),
        words,
        handsBack: null,
        interrupted: left,
        isCallerGone: () => Promise.resolve(false),
        isOver,
      });
  }

  public async stepEnded(step: ScriptOfStep): Promise<void> {
    await this.tools.stepEnded(step);
  }

  private async ofSession(
    sessionId: string,
    { words, left }: ToolArrival,
  ): Promise<ToolReply> {
    const callers = await this.sessions.callersOf([sessionId]);
    const caller = callers.get(sessionId) ?? null;
    if (caller === null) {
      return {
        code: TOOL_COMMAND_CODES.failed,
        out: "",
        err: SESSION_ENDED,
      };
    }
    const handsBack = AbortSignal.timeout(this.timings.handsBackMs);
    const { place, reply } = await this.placeOf(caller, {
      runs: words[0] === RUN,
      signal: AbortSignal.any([handsBack, left]),
    });
    if (place === null) {
      return reply;
    }
    return this.tools.command({
      caller: {
        kind: "agent",
        taskId: caller.taskId,
        sessionId,
        agent: caller.agent,
      },
      place: { repoId: place.repoId, worktree: place.path },
      rulesOf: async (tool) => ({
        ...(await this.flows.toolRulesOf(sessionId, tool)),
        stepConfirms: null,
      }),
      words,
      handsBack,
      interrupted: left,
      isCallerGone: () => this.isEnding(sessionId),
      isOver: () => !this.sessions.isLive(sessionId),
    });
  }

  private async isEnding(sessionId: string): Promise<boolean> {
    const isEnded = (): boolean =>
      this.sessions.isLeaving(sessionId) || !this.sessions.isLive(sessionId);
    const deadline = performance.now() + this.timings.callerEndsMs;
    while (!isEnded() && performance.now() < deadline) {
      await sleep(this.timings.pollMs);
    }
    return isEnded();
  }

  private async placeOf(
    { taskId, laneId }: SessionCaller,
    { runs, signal }: { runs: boolean; signal: AbortSignal },
  ): Promise<FoundPlace> {
    try {
      const settled = await this.worktrees.settled(taskId, signal);
      if (settled === null) {
        return STILL_PREPARING;
      }
      if (settled.kind === "failed") {
        return refused(WORKTREE_FAILED);
      }
      const { place } = settled;
      if (laneId !== null) {
        const lanes = await this.worktrees.lanesOfTask(taskId);
        const lane = lanes.find((one) => one.laneId === laneId) ?? null;
        return lane === null
          ? refused(LANE_GONE)
          : { place: { path: lane.path, repoId: place.repoId }, reply: null };
      }
      if (runs) {
        await this.launches.settledInWorktree(taskId, signal);
      }
      return { place, reply: null };
    } catch (error) {
      if (signal.aborted) {
        return STILL_PREPARING;
      }
      throw error;
    }
  }
}
