import { Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import {
  ProcessService,
  type RunOutput,
} from "@repo/core/modules/process/process.service";
import {
  type OutputState,
  OutputStateDomainService,
} from "@repo/core/modules/script/domain/services/output-state/output-state.domain-service";
import { ScriptInterpreterDomainService } from "@repo/core/modules/script/domain/services/script-interpreter/script-interpreter.domain-service";
import { FrozenScriptGateService } from "@repo/core/modules/script/services/frozen-script-gate/frozen-script-gate.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

export const REFRESH_TIMEOUT_MS = 10_000;
export const REFRESH_MAX_BYTES = 16 * 1024;

export interface OutputRefreshInput {
  runId: string;
  seq: number;
  key: string;
}

export type OutputRefreshFailure =
  | "changed"
  | "untrusted"
  | "no-worktree"
  | "timed-out"
  | "too-big"
  | "exited"
  | "invalid";

export type OutputRefreshAnswer =
  | { kind: "state"; state: OutputState; at: string }
  | {
      kind: "failed";
      reason: OutputRefreshFailure;
      last: OutputState | null;
      lastAt: string | null;
    };

interface ReadState {
  state: OutputState;
  at: string;
}

@Injectable()
export class OutputRefreshService {
  private readonly playing = new Map<
    string,
    Promise<OutputRefreshAnswer | null>
  >();
  private readonly read = new Map<string, ReadState>();

  public constructor(
    private readonly flows: FlowService,
    private readonly worktrees: WorktreeService,
    private readonly gate: FrozenScriptGateService,
    private readonly processes: ProcessService,
    private readonly interpreters: ScriptInterpreterDomainService,
    private readonly states: OutputStateDomainService,
    private readonly clock: ClockService,
  ) {}

  public refresh(
    input: OutputRefreshInput,
  ): Promise<OutputRefreshAnswer | null> {
    const key = [input.runId, input.seq, input.key].join("\n");
    const playing = this.playing.get(key) ?? null;
    if (playing !== null) {
      return playing;
    }
    const play = this.played(input, key).finally(() => {
      this.playing.delete(key);
    });
    this.playing.set(key, play);
    return play;
  }

  private async played(
    input: OutputRefreshInput,
    key: string,
  ): Promise<OutputRefreshAnswer | null> {
    const refresher = await this.flows.refresher(input);
    if (refresher === null) {
      return null;
    }
    const { taskId, script, value } = refresher;
    const place = await this.worktrees.placeOf(taskId);
    if (place === null) {
      return this.failed(key, "no-worktree");
    }
    const verdict = await this.gate.verdictIn({
      script,
      place: place.path,
      secrets: [],
    });
    if (verdict.kind !== "open") {
      return this.failed(
        key,
        verdict.kind === "changed" ? "changed" : "untrusted",
      );
    }
    const ran = await this.gate.fromCopy(script, (path) => {
      const { command, args } = this.interpreters.interpreterOf({
        content: script.content,
        path,
      });
      return this.processes.run({
        owner: { kind: "flow-refresh", id: input.runId },
        command,
        args,
        cwd: place.path,
        env: {},
        timeoutMs: REFRESH_TIMEOUT_MS,
        maxBytes: REFRESH_MAX_BYTES,
        input: new TextEncoder().encode(JSON.stringify({ value })),
      });
    });
    return this.answerOf(key, ran);
  }

  private answerOf(key: string, ran: RunOutput): OutputRefreshAnswer {
    if (ran.timedOut) {
      return this.failed(key, "timed-out");
    }
    if (ran.truncated) {
      return this.failed(key, "too-big");
    }
    if (ran.exit.code !== 0) {
      return this.failed(key, "exited");
    }
    const state = this.states.parsed(new TextDecoder().decode(ran.output));
    if (state === null) {
      return this.failed(key, "invalid");
    }
    const read = { state, at: this.clock.now().toISOString() };
    this.read.set(key, read);
    return { kind: "state", ...read };
  }

  private failed(
    key: string,
    reason: OutputRefreshFailure,
  ): OutputRefreshAnswer {
    const last = this.read.get(key) ?? null;
    return {
      kind: "failed",
      reason,
      last: last?.state ?? null,
      lastAt: last?.at ?? null,
    };
  }
}
