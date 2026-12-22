import { Injectable } from "@nestjs/common";
import {
  type FrozenScript,
  FlowService,
  type SuggesterInput,
} from "@repo/core/modules/flow/flow.service";
import {
  ProcessService,
  type RunOutput,
} from "@repo/core/modules/process/process.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { ScriptInterpreterDomainService } from "@repo/core/modules/script/domain/services/script-interpreter/script-interpreter.domain-service";
import {
  type Suggestion,
  SuggestionListDomainService,
} from "@repo/core/modules/script/domain/services/suggestion-list/suggestion-list.domain-service";
import {
  FrozenScriptGateService,
  type GateVerdict,
} from "@repo/core/modules/script/services/frozen-script-gate/frozen-script-gate.service";

export const SUGGEST_TIMEOUT_MS = 5000;
export const SUGGEST_MAX_BYTES = 1024 * 1024;

export interface SuggestInput extends SuggesterInput {
  query: string;
}

export type SuggestFailure =
  | "changed"
  | "timed-out"
  | "too-big"
  | "exited"
  | "invalid"
  | "superseded";

export type SuggestAnswer =
  | { kind: "suggestions"; suggestions: Suggestion[] }
  | {
      kind: "untrusted";
      script: string;
      reason: "new" | "changed";
      fingerprint: string;
      content: string;
    }
  | { kind: "failed"; reason: SuggestFailure };

const SUPERSEDED: SuggestAnswer = { kind: "failed", reason: "superseded" };

@Injectable()
export class SuggestRunService {
  private readonly live = new Map<string, AbortController>();

  public constructor(
    private readonly flows: FlowService,
    private readonly gate: FrozenScriptGateService,
    private readonly repos: RepoService,
    private readonly processes: ProcessService,
    private readonly interpreters: ScriptInterpreterDomainService,
    private readonly lists: SuggestionListDomainService,
  ) {}

  public async suggest({
    query,
    ...input
  }: SuggestInput): Promise<SuggestAnswer | null> {
    const key = [input.repoId, input.flow, input.input].join("\n");
    this.live.get(key)?.abort();
    const play = new AbortController();
    this.live.set(key, play);
    const superseded = (): boolean => play.signal.aborted;
    try {
      const script = await this.flows.suggester(input);
      const verdict =
        script === null || superseded()
          ? null
          : await this.gate.verdict({ script, worktree: script.root });
      if (superseded()) {
        return SUPERSEDED;
      }
      if (script === null || verdict === null) {
        return null;
      }
      if (verdict.kind !== "open") {
        return this.closedBy(verdict, script);
      }
      const ran = await this.played({
        script,
        cwd: (await this.repos.get(input.repoId)).root,
        input: JSON.stringify({
          query,
          flow: input.flow,
          input: input.input,
        }),
        signal: play.signal,
      });
      return superseded() ? SUPERSEDED : this.answerOf(ran);
    } finally {
      if (this.live.get(key) === play) {
        this.live.delete(key);
      }
    }
  }

  private closedBy(
    verdict: Exclude<GateVerdict, { kind: "open" }>,
    script: FrozenScript,
  ): SuggestAnswer {
    if (verdict.kind === "changed") {
      return { kind: "failed", reason: "changed" };
    }
    const { question } = verdict;
    return {
      kind: "untrusted",
      script: script.path,
      reason: question.kind === "changed" ? "changed" : "new",
      fingerprint: question.fingerprint,
      content: question.content,
    };
  }

  private played({
    script,
    cwd,
    input,
    signal,
  }: {
    script: FrozenScript;
    cwd: string;
    input: string;
    signal: AbortSignal;
  }): Promise<RunOutput> {
    return this.gate.fromCopy(script, (path) => {
      const { command, args } = this.interpreters.interpreterOf({
        content: script.content,
        path,
      });
      return this.processes.run({
        owner: { kind: "flow-suggest", id: script.path },
        command,
        args,
        cwd,
        env: {},
        timeoutMs: SUGGEST_TIMEOUT_MS,
        maxBytes: SUGGEST_MAX_BYTES,
        input: new TextEncoder().encode(input),
        signal,
      });
    });
  }

  private answerOf(ran: RunOutput): SuggestAnswer {
    if (ran.timedOut) {
      return { kind: "failed", reason: "timed-out" };
    }
    if (ran.truncated) {
      return { kind: "failed", reason: "too-big" };
    }
    if (ran.exit.code !== 0) {
      return { kind: "failed", reason: "exited" };
    }
    const suggestions = this.lists.parsed(new TextDecoder().decode(ran.output));
    return suggestions === null
      ? { kind: "failed", reason: "invalid" }
      : { kind: "suggestions", suggestions };
  }
}
