import { join } from "node:path";

import { Inject, Injectable, type OnModuleDestroy } from "@nestjs/common";
import { VersionedStream } from "@repo/core/libs/async/versioned-stream";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import {
  FlowService,
  type InputValue,
  type StepTestFrom,
  type StepTestPlan,
  type StepTestTarget,
} from "@repo/core/modules/flow/flow.service";
import { GitService } from "@repo/core/modules/git/git.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  type OutputPiece,
  ProcessService,
} from "@repo/core/modules/process/process.service";
import {
  SCRIPT_DISK_PORT,
  type ScriptDiskPort,
} from "@repo/core/modules/script/adapters/script-disk/script-disk.port";
import type { ScriptLog } from "@repo/core/modules/script/domain/script-run/script-run.aggregate";
import { ScriptInterpreterDomainService } from "@repo/core/modules/script/domain/services/script-interpreter/script-interpreter.domain-service";
import {
  SCRIPT_LOG_LIMITS,
  type ScriptLogBuffer,
  ScriptLogDomainService,
} from "@repo/core/modules/script/domain/services/script-log/script-log.domain-service";
import { StepInputDomainService } from "@repo/core/modules/script/domain/services/step-input/step-input.domain-service";
import { FrozenScriptGateService } from "@repo/core/modules/script/services/frozen-script-gate/frozen-script-gate.service";
import { SessionService } from "@repo/core/modules/session/session.service";

export type { StepTestTarget };

export interface StepTestInput extends StepTestTarget {
  inputs: Record<string, string> | null;
  orgId: string | null;
}

export type StepTestStatus = "running" | "passed" | "failed";

export type StepTestFailure =
  | { kind: "untrusted" }
  | { kind: "changed" }
  | { kind: "secrets"; missing: string[]; unreadable: boolean }
  | { kind: "worktree" }
  | { kind: "timeout" };

export interface StepTestOutput {
  key: string;
  value: string;
}

export interface StepTestInputValue {
  name: string;
  value: string;
  secret: boolean;
}

export type StepTestViewFrom =
  | { kind: "run"; at: string }
  | { kind: "example" };

export interface StepTestView {
  flowId: string;
  stepId: string;
  script: string;
  status: StepTestStatus;
  failure: StepTestFailure | null;
  inputs: StepTestInputValue[];
  argument: string;
  from: StepTestViewFrom;
  secrets: string[];
  startedAt: string;
  durationMs: number | null;
  exitCode: number | null;
  signal: string | null;
  log: ScriptLog;
  outputs: StepTestOutput[];
}

export interface WatchStepTestOptions {
  signal?: AbortSignal | undefined;
}

interface LiveTest {
  readonly key: string;
  readonly buffer: ScriptLogBuffer;
  readonly outputs: StepTestOutput[];
  view: StepTestView;
}

interface TestEnd {
  failure: StepTestFailure | null;
  exitCode: number | null;
  signal: string | null;
}

interface TestPlace {
  cwd: string;
  worktree: { root: string; path: string } | null;
}

const NOT_RUN = { exitCode: null, signal: null } as const;

export const STEP_TEST_WORKTREE = "worktree";

const COULD_NOT_RUN =
  "Verdikt could not run this test: see the app's log for the reason.\n";

function keyOf({ flowId, stepId }: StepTestTarget): string {
  return JSON.stringify([flowId, stepId]);
}

function shownInputs(inputs: readonly InputValue[]): StepTestInputValue[] {
  return inputs.map(({ name, value, secret }) => ({
    name,
    value: secret ? "" : value,
    secret,
  }));
}

function shownFrom(from: StepTestFrom): StepTestViewFrom {
  return from.kind === "run"
    ? { kind: "run", at: from.at.toISOString() }
    : { kind: "example" };
}

@Injectable()
export class StepTestService implements OnModuleDestroy {
  private readonly tests = new Map<string, LiveTest>();
  private readonly streams = new Map<string, VersionedStream<StepTestView>>();
  private readonly processIds = new WeakMap<LiveTest, string>();
  private readonly logger: LoggerPort;

  public constructor(
    private readonly flows: FlowService,
    private readonly git: GitService,
    @Inject(SCRIPT_DISK_PORT) private readonly disk: ScriptDiskPort,
    private readonly gate: FrozenScriptGateService,
    private readonly secrets: FlowSecretService,
    private readonly sessions: SessionService,
    private readonly processes: ProcessService,
    private readonly interpreters: ScriptInterpreterDomainService,
    private readonly stepInputs: StepInputDomainService,
    private readonly logs: ScriptLogDomainService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "script" });
  }

  public async start({
    inputs,
    orgId,
    ...target
  }: StepTestInput): Promise<StepTestView> {
    const planned = await this.flows.stepTestOf({ ...target, orgId });
    if (planned === null) {
      throw new ArgumentInvalidException(
        "This step is not a script step of this flow.",
      );
    }
    const plan: StepTestPlan = {
      ...planned,
      inputs: planned.inputs.map((input) => ({
        ...input,
        value: this.givenOf(input, inputs?.[input.name] ?? null),
      })),
    };
    const key = keyOf(target);
    await this.stopped(key);
    const test: LiveTest = {
      key,
      buffer: this.logs.buffer(SCRIPT_LOG_LIMITS, {
        text: (text) => this.secrets.maskText(text),
        cutAt: (text) => this.secrets.logCutAt(text),
      }),
      outputs: [],
      view: {
        ...target,
        script: plan.script.path,
        status: "running",
        failure: null,
        inputs: shownInputs(plan.inputs),
        argument: plan.argument,
        from: shownFrom(plan.from),
        secrets: plan.secrets,
        startedAt: this.clock.now().toISOString(),
        durationMs: null,
        exitCode: null,
        signal: null,
        log: { lines: [], dropped: 0 },
        outputs: [],
      },
    };
    this.tests.set(key, test);
    this.published(test);
    void this.played(test, plan);
    return test.view;
  }

  public get(target: StepTestTarget): StepTestView | null {
    return this.tests.get(keyOf(target))?.view ?? null;
  }

  public async *watch(
    target: StepTestTarget,
    { signal }: WatchStepTestOptions = {},
  ): AsyncGenerator<StepTestView> {
    const changes = this.streamOf(keyOf(target)).changes({
      after: 0,
      signal,
    });
    for await (const { value } of changes) {
      yield value;
    }
  }

  public async onModuleDestroy(): Promise<void> {
    const keys = [...this.tests.keys()];
    await Promise.all(keys.map((key) => this.stopped(key)));
  }

  private streamOf(key: string): VersionedStream<StepTestView> {
    const known = this.streams.get(key);
    if (known !== undefined) {
      return known;
    }
    const stream = new VersionedStream<StepTestView>({
      same: (shown, value) => shown === value,
    });
    this.streams.set(key, stream);
    return stream;
  }

  private isLive(test: LiveTest): boolean {
    return this.tests.get(test.key) === test;
  }

  private published(test: LiveTest): void {
    if (!this.isLive(test)) {
      return;
    }
    test.view = {
      ...test.view,
      log: this.logs.log(test.buffer),
      outputs: [...test.outputs],
    };
    this.streamOf(test.key).publish(test.view);
  }

  private async stopped(key: string): Promise<void> {
    const test = this.tests.get(key);
    if (test === undefined) {
      return;
    }
    this.tests.delete(key);
    const processId = this.processIds.get(test);
    if (processId !== undefined) {
      await this.processes.reap(processId);
    }
  }

  private async played(test: LiveTest, plan: StepTestPlan): Promise<void> {
    let place: TestPlace | null = null;
    let scratch: string | null = null;
    try {
      scratch = await this.disk.scratch();
      place = await this.placed(scratch, plan);
      const end =
        place === null
          ? { failure: { kind: "worktree" as const }, ...NOT_RUN }
          : await this.ran(test, { plan, cwd: place.cwd });
      this.ended(test, end);
    } catch (error) {
      this.logger.error("a step test could not run", { err: error });
      this.said(test, COULD_NOT_RUN);
      this.ended(test, { failure: null, ...NOT_RUN });
    } finally {
      await this.cleaned(place, scratch);
    }
  }

  private async placed(
    scratch: string,
    plan: StepTestPlan,
  ): Promise<TestPlace | null> {
    if (plan.repoRoot === null) {
      return { cwd: scratch, worktree: null };
    }
    const path = join(scratch, STEP_TEST_WORKTREE);
    const added = await this.git.addDetachedWorktree({
      root: plan.repoRoot,
      path,
      commit: "HEAD",
    });
    if (!added) {
      return null;
    }
    const written = await this.disk.writeScript({
      worktree: path,
      path: plan.script.path,
      content: plan.script.content,
    });
    const place = { cwd: path, worktree: { root: plan.repoRoot, path } };
    if (!written) {
      await this.cleaned(place, null);
      return null;
    }
    return place;
  }

  private async cleaned(
    place: TestPlace | null,
    scratch: string | null,
  ): Promise<void> {
    try {
      if (place?.worktree !== null && place?.worktree !== undefined) {
        await this.git.removeWorktree({ ...place.worktree, force: true });
      }
      if (scratch !== null) {
        await this.disk.discard(scratch);
      }
    } catch (error) {
      this.logger.warn("the throwaway worktree of a step test stayed", {
        err: error,
      });
    }
  }

  private async ran(
    test: LiveTest,
    { plan, cwd }: { plan: StepTestPlan; cwd: string },
  ): Promise<TestEnd> {
    const { script } = plan;
    const verdict = await this.gate.verdictIn({
      script,
      place: cwd,
      secrets: plan.secrets,
    });
    if (verdict.kind !== "open") {
      return { failure: { kind: verdict.kind }, ...NOT_RUN };
    }
    const secret = await this.secrets.environmentFor({
      from: { taskId: null },
      flow: plan.flow,
      names: plan.secrets,
    });
    if (secret.missing.length > 0 || secret.unreadable) {
      this.said(test, this.stepInputs.secretsLine(secret, "test"));
      return {
        failure: {
          kind: "secrets",
          missing: secret.missing,
          unreadable: secret.unreadable,
        },
        ...NOT_RUN,
      };
    }
    if (!this.isLive(test)) {
      return { failure: null, ...NOT_RUN };
    }
    const channel = await this.sessions.commandChannel({
      step: null,
      declared: plan.declared,
      onAnswer: null,
      onTool: null,
      onOutput: ({ key, value }) => {
        test.outputs.push({ key, value: this.secrets.maskText(value) });
        this.published(test);
      },
    });
    try {
      return await this.gate.fromCopy(script, (path) =>
        this.spawned(test, {
          plan,
          cwd,
          path,
          env: { ...secret.env, ...channel.env },
        }),
      );
    } finally {
      channel.close();
    }
  }

  private async spawned(
    test: LiveTest,
    {
      plan,
      cwd,
      path,
      env,
    }: {
      plan: StepTestPlan;
      cwd: string;
      path: string;
      env: Record<string, string>;
    },
  ): Promise<TestEnd> {
    const { script } = plan;
    const { command, args } = this.interpreters.interpreterOf({
      content: script.content,
      path,
    });
    const started = await this.processes.start({
      owner: { kind: "flow-step-test", id: test.key },
      command,
      args,
      cwd,
      env: {
        ...env,
        VERDIKT_INPUT_ARGUMENTS: plan.argument,
        VERDIKT_FLOW_DIR: this.gate.folderOf({ script, place: cwd }),
      },
      afterExit: "reap",
      timeoutMs: plan.timeoutMs,
      input: JSON.stringify({
        inputs: this.stepInputs.inputsOf(plan),
        steps: {},
        task: { id: null, branch: null, worktree: cwd, repo: null },
      }),
      onOutput: (piece: OutputPiece) => {
        this.logs.take(test.buffer, piece);
        this.published(test);
      },
    });
    this.processIds.set(test, started.id);
    if (!this.isLive(test)) {
      await this.processes.reap(started.id);
    }
    const exit = await started.exited;
    return {
      failure: started.timedOut() ? { kind: "timeout" } : null,
      exitCode: exit.code,
      signal: exit.signal,
    };
  }

  private said(test: LiveTest, text: string): void {
    this.logs.take(test.buffer, {
      stream: "err",
      bytes: new TextEncoder().encode(text),
    });
  }

  private ended(test: LiveTest, { failure, exitCode, signal }: TestEnd): void {
    this.logs.flush(test.buffer);
    this.processIds.delete(test);
    const passed = failure === null && exitCode === 0;
    test.view = {
      ...test.view,
      status: passed ? "passed" : "failed",
      failure,
      exitCode,
      signal,
      durationMs: this.clock.now().getTime() - Date.parse(test.view.startedAt),
    };
    this.published(test);
  }

  private givenOf(input: InputValue, given: string | null): string {
    if (given === null || (input.secret && given === "")) {
      return input.value;
    }
    return given;
  }
}
