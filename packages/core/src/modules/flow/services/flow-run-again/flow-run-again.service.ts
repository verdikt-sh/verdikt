import { randomUUID } from "node:crypto";

import { Inject, Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import { FlowProblemVO } from "@repo/core/modules/flow/domain/flow-problem/flow-problem.vo";
import { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { FlowChildRunOverException } from "@repo/core/modules/flow/domain/flow-run/flow-run.exceptions";
import { FlowNotFoundException } from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import type {
  FlowAgainFrom,
  FlowLaunch,
  FlowSnapshot,
  FlowSource,
  InputValue,
  SnapshotSkillStep,
  StepTarget,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { UnreadScript } from "@repo/core/modules/flow/domain/flow/unread-script.types";
import { ItemOverrideDomainService } from "@repo/core/modules/flow/domain/services/item-override/item-override.domain-service";
import { RunAgainDomainService } from "@repo/core/modules/flow/domain/services/run-again/run-again.domain-service";
import type {
  AbTarget,
  AgainStart,
  ModifiedPlan,
} from "@repo/core/modules/flow/domain/services/run-again/run-again.types";
import { StepAgentDomainService } from "@repo/core/modules/flow/domain/services/step-agent/step-agent.domain-service";
import { SkillPickVO } from "@repo/core/modules/flow/domain/skill-pick/skill-pick.vo";
import { FlowCatalogService } from "@repo/core/modules/flow/services/flow-catalog/flow-catalog.service";
import { shownSourceOf } from "@repo/core/modules/flow/services/flow-detail-view/flow-detail-view.service";
import type {
  AbAgain,
  AgainExpand,
  AgainInNewTask,
  AgainLaunch,
  AgainPreviewed,
  BrokenFlow,
  FlowStartAsked,
  FlowStartTarget,
  RunAgainView,
} from "@repo/core/modules/flow/services/flow-run-again/flow-run-again.types";
import { FlowRunCodeService } from "@repo/core/modules/flow/services/flow-run-code/flow-run-code.service";
import type { CodeLeaving } from "@repo/core/modules/flow/services/flow-run-code/flow-run-code.types";
import { FlowRunKeyService } from "@repo/core/modules/flow/services/flow-run-key/flow-run-key.service";
import { FlowRunNoticeService } from "@repo/core/modules/flow/services/flow-run-notice/flow-run-notice.service";
import { FlowRunQueueService } from "@repo/core/modules/flow/services/flow-run-queue/flow-run-queue.service";
import { FlowScriptStepService } from "@repo/core/modules/flow/services/flow-script-step/flow-script-step.service";
import { FlowStartCheckService } from "@repo/core/modules/flow/services/flow-start-check/flow-start-check.service";
import type { ExpandInput } from "@repo/core/modules/flow/services/flow-start-check/flow-start.types";
import { FlowTaskTurnService } from "@repo/core/modules/flow/services/flow-task-turn/flow-task-turn.service";
import { FlowToolCheckService } from "@repo/core/modules/flow/services/flow-tool-check/flow-tool-check.service";
import { LaunchToolsService } from "@repo/core/modules/flow/services/launch-tools/launch-tools.service";
import { TaskScriptsService } from "@repo/core/modules/flow/services/task-scripts/task-scripts.service";
import { AGENT_DEFAULT_MODEL } from "@repo/core/modules/session/session.service";
import { SkillService } from "@repo/core/modules/skill/skill.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

const LAUNCHED_FROM: Readonly<Record<FlowSource["kind"], FlowAgainFrom>> = {
  base: "base",
  "working-tree": "local",
  worktree: "worktree",
};

function commitOf(source: FlowSource | null): string | null {
  return source?.kind === "base" ? source.commit : null;
}

function listed(scripts: readonly UnreadScript[]): string {
  return scripts.map(({ path }) => `./${path}`).join(", ");
}

function refusalOf({ refused, unread }: FlowLaunch): string | null {
  const gone = unread.filter(({ missing }) => missing);
  if (gone.length > 0) {
    return `The task's branch has no ${listed(gone)}: bring it in from the base branch, then run the flow again.`;
  }
  return unread.length === 0
    ? refused
    : `Verdikt cannot read ${listed(unread)}: a script is a regular UTF-8 file of at most 256 KiB, and a file an MCP server runs one of at most 128 MiB.`;
}

function givenAgain(
  { type, value }: InputValue,
  { skillVersions }: FlowSnapshot,
): string {
  const version =
    type === "skill"
      ? (skillVersions.find(({ skill }) => skill === value) ?? null)
      : null;
  return version === null ? value : SkillPickVO.textOf(version);
}

function movedInputsOf({ flow, otherLabels }: FlowLaunch): string[] {
  const moved = new Set(
    otherLabels
      .filter(({ needsOwnTask }) => !needsOwnTask)
      .map(({ key }) => key),
  );
  return flow.labels.flatMap(({ key, value }) =>
    value.kind === "input" && moved.has(key) ? [value.name] : [],
  );
}

@Injectable()
export class FlowRunAgainService {
  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly again: RunAgainDomainService,
    private readonly scriptSteps: FlowScriptStepService,
    private readonly notice: FlowRunNoticeService,
    private readonly clock: ClockService,
    private readonly worktrees: WorktreeService,
    private readonly catalog: FlowCatalogService,
    private readonly startCheck: FlowStartCheckService,
    private readonly agents: StepAgentDomainService,
    private readonly overrides: ItemOverrideDomainService,
    private readonly queue: FlowRunQueueService,
    private readonly keys: FlowRunKeyService,
    private readonly launchTools: LaunchToolsService,
    private readonly taskScripts: TaskScriptsService,
    private readonly skills: SkillService,
    private readonly tasks: FlowTaskTurnService,
    private readonly code: FlowRunCodeService,
    private readonly toolChecks: FlowToolCheckService,
  ) {}

  public async earlier(runId: string): Promise<FlowRunAggregate> {
    const run = await this.runs.getById(runId);
    if (run === null || !run.isOver()) {
      throw new ArgumentInvalidException(
        "only a flow run that is over can run again",
        { metadata: { runId } },
      );
    }
    if (run.parent() !== null) {
      throw new FlowChildRunOverException(
        "a child run runs again through its parent's flow: step",
        { metadata: { runId } },
      );
    }
    return run;
  }

  public fromOf(
    run: FlowRunAggregate,
    asked: FlowAgainFrom | null,
  ): FlowAgainFrom {
    return asked ?? LAUNCHED_FROM[run.source?.kind ?? "base"];
  }

  public async startOf(target: FlowStartTarget): Promise<ExpandInput> {
    return "runId" in target
      ? this.expandOf(await this.earlier(target.runId), {
          from: target.from,
          goal: target.ab?.goal ?? null,
        })
      : { ...target, repoId: await this.repoOf(target) };
  }

  private async repoOf({ taskId, repoId }: FlowStartAsked): Promise<string> {
    const place =
      taskId === null ? null : await this.worktrees.repoPlaceOf(taskId);
    const own = place?.repoId ?? repoId;
    if (own === null) {
      throw new ArgumentInvalidException("a flow starts in a repo", {
        metadata: { taskId },
      });
    }
    return own;
  }

  public async expandOf(
    run: FlowRunAggregate,
    { from, goal }: AgainExpand,
  ): Promise<ExpandInput> {
    const place = await this.worktrees.repoPlaceOf(run.taskId);
    if (place === null) {
      throw new ArgumentInvalidException(
        "the task of this flow run has no worktree ready",
        { metadata: { runId: run.id } },
      );
    }
    const argument = (goal ?? run.snapshot.argument).trim();
    const { inputs, launch, outside } = run.snapshot;
    const isFilled = argument === "" && inputs.length > 0;
    return {
      repoId: place.repoId,
      prompt: `/${run.ref.name} ${argument}`.trim(),
      choices: this.choicesOf(run),
      stepsAgent: this.agents.agentOf(launch?.agent ?? null),
      inputs: isFilled
        ? Object.fromEntries(
            inputs.map((input) => [
              input.name,
              givenAgain(input, run.snapshot),
            ]),
          )
        : null,
      from:
        from === "worktree" ? { kind: "worktree", launched: run.source } : from,
      startRef: null,
      taskId: run.taskId,
      ranWith: Object.fromEntries(
        inputs.map(({ name, value }) => [name, value]),
      ),
      outside:
        outside === null || isFilled ? outside : { ...outside, inputs: [] },
      permissionCap: launch?.permissionCap ?? null,
    };
  }

  private choicesOf({ snapshot }: FlowRunAggregate): ExpandInput["choices"] {
    const { launch, steps } = snapshot;
    const skill =
      steps.find(
        (step): step is SnapshotSkillStep =>
          step.kind === "skill" &&
          this.agents.agentOf(step.agent) ===
            this.agents.agentOf(launch?.agent ?? null),
      ) ?? null;
    return {
      model: launch?.model ?? skill?.model ?? AGENT_DEFAULT_MODEL,
      effort: launch?.effort ?? skill?.effort ?? "high",
      permissionMode: launch?.permissionMode ?? "ask",
      fastMode: launch?.fastMode ?? false,
    };
  }

  private inNewTask(
    run: FlowRunAggregate,
    {
      input: { repoId, prompt, choices, stepsAgent, from },
      launch,
    }: Pick<AgainPreviewed, "input" | "launch">,
  ): AgainInNewTask {
    const { snapshot, source, ref } = run;
    const { inputs, argumentSecret } = snapshot;
    const secrets = inputs.filter(({ secret }) => secret);
    const launched = source?.kind === "worktree" ? source.launched : source;
    const readFrom = launched?.kind === "working-tree" ? "local" : "base";
    return {
      repoId,
      prompt: inputs.length > 0 || argumentSecret ? `/${ref.name}` : prompt,
      inputs:
        inputs.length === 0
          ? null
          : Object.fromEntries(
              inputs
                .filter(({ secret }) => !secret)
                .map((input) => [input.name, givenAgain(input, snapshot)]),
            ),
      from: typeof from === "string" ? from : readFrom,
      choices,
      stepsAgent: stepsAgent ?? null,
      agents: [...new Set(this.overrides.agentsOf(launch?.flow ?? snapshot))],
      onCheckout: launch?.onCheckout === true,
      secrets: secrets.map(({ name }) => name),
    };
  }

  public async brokenAt(
    run: FlowRunAggregate,
    { repoId, from }: Pick<ExpandInput, "repoId" | "from">,
  ): Promise<BrokenFlow | null> {
    const { flows, origins } = await this.catalog.launchable({
      repoId,
      from,
      startRef: null,
      taskId: run.taskId,
    });
    const flow = flows.find(({ ref }) => ref.name === run.ref.name) ?? null;
    const problem = flow?.problem ?? null;
    if (flow === null || problem === null) {
      return null;
    }
    return {
      source: origins.get(this.catalog.idOf(flow.ref))?.source ?? null,
      refusal: `/${flow.ref.name} cannot run: ${new FlowProblemVO(problem).summary()}`,
    };
  }

  public async view(
    run: FlowRunAggregate,
    { launch, broken, from, input }: AgainPreviewed,
  ): Promise<RunAgainView> {
    const { target, plan } = this.plannedWith(run, launch);
    const otherLabels = launch?.otherLabels ?? [];
    const refused =
      launch === null ? (broken?.refusal ?? null) : refusalOf(launch);
    const number = await this.nextNumberOf(run);
    return {
      runId: run.id,
      taskId: run.taskId,
      flowId: this.catalog.idOf(run.ref),
      flowName: run.snapshot.name,
      number,
      from,
      level: run.ref.level,
      source: shownSourceOf(launch?.source ?? broken?.source ?? null),
      commitBefore: commitOf(run.source),
      commitAfter: launch === null ? null : commitOf(launch.source),
      refused,
      rows: plan?.rows ?? [],
      flowGone: launch === null && broken === null,
      unchanged: plan?.start === null && otherLabels.length === 0,
      changed: refused !== null || this.isChanged(run, launch),
      inWorktree: from === "worktree" && this.readsWorktree(launch),
      code: await this.code.viewOf(run, { plan, number }),
      ab: target === null ? null : { ...target, goal: run.snapshot.argument },
      otherLabels,
      newTask: this.inNewTask(run, { input, launch }),
    };
  }

  private plannedWith(
    run: FlowRunAggregate,
    launch: FlowLaunch | null,
  ): { target: AbTarget | null; plan: ModifiedPlan | null } {
    if (launch === null) {
      return { target: this.again.abOf(run), plan: null };
    }
    const moved = movedInputsOf(launch);
    return {
      target: this.again.abWith(run, { next: launch.flow, moved }),
      plan: this.again.modified(run, { next: launch.flow, moved }),
    };
  }

  private isChanged(run: FlowRunAggregate, launch: FlowLaunch | null): boolean {
    return (
      launch === null ||
      launch.otherLabels.length > 0 ||
      this.again.isChanged(run, launch.flow)
    );
  }

  public async started(
    run: FlowRunAggregate,
    { launch: asked, ab, withoutTools, askToolsOf }: AgainLaunch,
  ): Promise<StepTarget | null> {
    if (asked === null) {
      throw new FlowNotFoundException(
        "the flow of this run cannot be launched in this repository",
      );
    }
    const launch = await this.startCheck.check({
      launch: asked,
      withoutTools,
      askToolsOf,
    });
    const { snapshot, start } = this.planOf(run, { launch, ab });
    await this.skills.keepVersions(launch.skills);
    const at = run.startsAgainAt(this.clock.now());
    const next = await this.queue.startsIn(run.taskId, async () => {
      await this.tasks.turnOn(run.taskId);
      const again = FlowRunAggregate.startAgain({
        id: uuidV7(at),
        taskId: run.taskId,
        key: await this.keys.next(run.taskId),
        sessionId: randomUUID(),
        ref: launch.ref,
        source: launch.source,
        snapshot,
        at,
        labels: launch.labels,
        ...start,
      });
      const inWorktree = this.readsWorktree(launch);
      await this.queue.queued(again.id, async () => {
        await this.launchTools.leaveOut(run.taskId, {
          tools: launch.trusts.offered,
          withoutTools,
        });
        await this.savedInItsCode(run, { again, start, launch, inWorktree });
        const current = again.currentStep();
        if (
          current !== null &&
          !again.isOver() &&
          again.variantRequest()?.kind !== "starting"
        ) {
          await this.scriptSteps.opened(again, {
            from: null,
            next: current,
            at,
          });
        }
        this.notice.runChanged(again);
      });
      return again;
    });
    const last = next.currentStep();
    return last === null ? null : next.runs().targetAt(last.seq);
  }

  private async savedInItsCode(
    run: FlowRunAggregate,
    leaving: CodeLeaving,
  ): Promise<void> {
    const { again } = leaving;
    await this.code.savedWith(run.taskId, async () => {
      await this.code.leaves(run, leaving);
      await this.taskScripts.bring(run.taskId, again.snapshot);
      await this.toolChecks.beforeSave(again);
      await this.runs.save(again);
    });
  }

  private readsWorktree(launch: FlowLaunch | null): boolean {
    return launch?.source === null
      ? this.again.runsOfRepo(launch.flow)
      : launch?.source.kind === "worktree";
  }

  private planOf(
    run: FlowRunAggregate,
    { launch, ab }: { launch: FlowLaunch; ab: AbAgain | null },
  ): { snapshot: FlowSnapshot; start: AgainStart } {
    const { flow } = launch;
    const moved = movedInputsOf(launch);
    if (ab === null) {
      const { start } = this.again.modified(run, { next: flow, moved });
      if (start === null) {
        throw new ArgumentInvalidException(
          "nothing changed since the earlier run",
          { metadata: { runId: run.id } },
        );
      }
      return { snapshot: flow, start };
    }
    return this.again.ab(run, {
      next: flow,
      moved,
      from: ab.from,
      variants: ab.variants,
    });
  }

  private async nextNumberOf(run: FlowRunAggregate): Promise<number> {
    const runs = await this.runs.ofTasks([run.taskId]);
    return run.nextNumberIn(runs);
  }
}
