import { Entity } from "@repo/core/libs/ddd/entity.base";
import type {
  AutomationAgent,
  AutomationCopy,
  AutomationDraft,
  AutomationFlow,
  AutomationInputs,
  AutomationOwner,
  AutomationPause,
  AutomationRepo,
  AutomationStart,
  AutomationToolRef,
  EventFills,
  ReadingChange,
  ToolStart,
} from "@repo/core/modules/automation/domain/automation/automation.types";

interface AutomationProps extends AutomationDraft, AutomationOwner {
  enabled: boolean;
  deviceId: string | null;
  takeOvers: number;
  checkedUntil: Date;
  pause: AutomationPause | null;
  deletedAt: Date | null;
}

export interface CreateAutomationInput {
  id: string;
  owner: AutomationOwner;
  draft: AutomationDraft;
  at: Date;
}

export interface ReceivedInput {
  repoId: string | null;
  at: Date;
}

interface Shared extends Omit<
  AutomationCopy,
  "id" | "orgId" | "owner" | "starts" | "createdAt" | "updatedAt"
> {
  starts: AutomationStart;
}

function agentShared(agent: AutomationAgent | null): unknown {
  return agent === null
    ? null
    : [
        agent.id,
        agent.model,
        agent.effort,
        agent.permissionMode,
        agent.fastMode,
      ];
}

const NO_FILLS: EventFills = { inputs: {}, launchText: null };

export function fillsOf(starts: AutomationStart): EventFills {
  return starts.kind === "schedule" ? NO_FILLS : starts.fills;
}

function sortedEntries(
  values: Readonly<Record<string, string>>,
): [string, string][] {
  return Object.entries(values).toSorted(([one], [other]) =>
    one < other ? -1 : 1,
  );
}

function startShared(starts: AutomationStart): unknown {
  if (starts.kind === "schedule") {
    return [starts.kind, starts.cron];
  }
  const { kind, tool, values, whose, fills, everyMinutes } = starts;
  return [
    kind,
    [tool.level, tool.name],
    sortedEntries(values),
    [whose.kind, whose.kind === "chosen" ? whose.people : []],
    [sortedEntries(fills.inputs), fills.launchText],
    everyMinutes,
  ];
}

function startAfter(
  copied: AutomationCopy["starts"],
  kept: AutomationStart | null,
): AutomationStart {
  if (copied.kind !== "cron-alone") {
    return copied;
  }
  return kept === null || kept.kind === "schedule"
    ? { kind: "schedule", cron: copied.cron }
    : kept;
}

function isSameStart(one: AutomationStart, other: AutomationStart): boolean {
  return (
    JSON.stringify(startShared(one)) === JSON.stringify(startShared(other))
  );
}

function holdsSameTools(one: AutomationRepo, other: AutomationRepo): boolean {
  return (
    (one.id !== null && one.id === other.id) ||
    (one.remote !== null && one.remote === other.remote)
  );
}

function readsAlike(one: ToolStart, other: ToolStart): boolean {
  return (
    one.tool.level === other.tool.level &&
    one.tool.name === other.tool.name &&
    JSON.stringify(sortedEntries(one.values)) ===
      JSON.stringify(sortedEntries(other.values))
  );
}

function sharedOf(automation: Shared): string {
  const { flow, repo, inputs } = automation;
  return JSON.stringify({
    name: automation.name,
    flow: [flow.level, flow.name],
    repo: [repo.name, repo.remote],
    launchText: automation.launchText,
    inputs: [Object.entries(inputs.values), inputs.secrets],
    agent: agentShared(automation.agent),
    starts: startShared(automation.starts),
    enabled: automation.enabled,
    deviceId: automation.deviceId,
    takeOvers: automation.takeOvers,
    deletedAt: automation.deletedAt,
  } satisfies Record<keyof Shared, unknown>);
}

export function isSameRepo(
  one: AutomationCopy["repo"],
  other: AutomationCopy["repo"],
): boolean {
  return one.remote === null && other.remote === null
    ? one.name === other.name
    : one.remote === other.remote;
}

function tidiedStart(starts: AutomationStart): AutomationStart {
  return starts.kind === "schedule"
    ? { ...starts, cron: starts.cron.trim().split(/\s+/u).join(" ") }
    : starts;
}

function tidied(draft: AutomationDraft): AutomationDraft {
  return {
    ...draft,
    name: draft.name.trim(),
    launchText: draft.launchText?.trim() ?? null,
    starts: tidiedStart(draft.starts),
  };
}

export class AutomationAggregate extends Entity<AutomationProps> {
  public static create({
    id,
    owner: { orgId, owner },
    draft,
    at,
  }: CreateAutomationInput): AutomationAggregate {
    return new AutomationAggregate({
      id,
      props: {
        ...tidied(draft),
        orgId,
        owner,
        enabled: true,
        deviceId: null,
        takeOvers: 0,
        checkedUntil: at,
        pause: null,
        deletedAt: null,
      },
      createdAt: at,
      updatedAt: at,
    });
  }

  public static receive(
    { id, createdAt, updatedAt, repo, ...copy }: AutomationCopy,
    { repoId, at }: ReceivedInput,
  ): AutomationAggregate {
    return new AutomationAggregate({
      id,
      props: {
        ...copy,
        starts: startAfter(copy.starts, null),
        repo: { ...repo, id: repoId },
        checkedUntil: at,
        pause: null,
      },
      createdAt,
      updatedAt,
    });
  }

  public get orgId(): string {
    return this.props.orgId;
  }

  public get owner(): string {
    return this.props.owner;
  }

  public get name(): string {
    return this.props.name;
  }

  public get flow(): AutomationFlow {
    return this.props.flow;
  }

  public get repo(): AutomationRepo {
    return this.props.repo;
  }

  public get launchText(): string | null {
    return this.props.launchText;
  }

  public get inputs(): AutomationInputs {
    return this.props.inputs;
  }

  public get agent(): AutomationAgent | null {
    return this.props.agent;
  }

  public get starts(): AutomationStart {
    return this.props.starts;
  }

  public get cron(): string | null {
    const { starts } = this.props;
    return starts.kind === "schedule" ? starts.cron : null;
  }

  public get followedTrigger(): ToolStart | null {
    const { starts, enabled } = this.props;
    return starts.kind === "tool" &&
      enabled &&
      this.runsHere &&
      !this.isDeleted()
      ? starts
      : null;
  }

  public get triggerTool(): AutomationToolRef | null {
    const { starts, repo } = this.props;
    if (starts.kind !== "tool") {
      return null;
    }
    const { level, name } = starts.tool;
    return { level, repoId: level === "personal" ? null : repo.id, name };
  }

  public get enabled(): boolean {
    return this.props.enabled;
  }

  public get deviceId(): string | null {
    return this.props.deviceId;
  }

  public get takeOvers(): number {
    return this.props.takeOvers;
  }

  public get runsHere(): boolean {
    return this.props.deviceId === null;
  }

  public get checkedUntil(): Date {
    return this.props.checkedUntil;
  }

  public get pause(): AutomationPause | null {
    return this.props.pause;
  }

  public get deletedAt(): Date | null {
    return this.props.deletedAt;
  }

  public isDeleted(): boolean {
    return this.props.deletedAt !== null;
  }

  public readingAfter(before: AutomationAggregate | null): ReadingChange {
    const read = before?.followedTrigger ?? null;
    const reads = this.followedTrigger;
    if (reads === null) {
      return read === null ? "goes-on" : "ends";
    }
    return read !== null && readsAlike(read, reads) && this.keepsToolOf(before)
      ? "goes-on"
      : "starts-again";
  }

  public forgetsEventsOf(before: AutomationAggregate | null): boolean {
    const known = before?.starts ?? null;
    const { starts } = this.props;
    return (
      known?.kind === "tool" &&
      (starts.kind !== "tool" ||
        !readsAlike(known, starts) ||
        !this.keepsToolOf(before))
    );
  }

  private keepsToolOf(before: AutomationAggregate | null): boolean {
    return (
      this.triggerTool?.level !== "project" ||
      (before !== null && holdsSameTools(before.repo, this.props.repo))
    );
  }

  public isAsRead(read: AutomationAggregate): boolean {
    return this.updatedAt.getTime() === read.updatedAt.getTime();
  }

  public change(draft: AutomationDraft, at: Date): void {
    const { name, flow, repo, launchText, inputs, agent, starts } =
      tidied(draft);
    if (!isSameStart(starts, this.props.starts) || this.props.pause !== null) {
      this.props.starts = starts;
      this.props.checkedUntil = at;
    }
    this.props.name = name;
    this.props.flow = flow;
    this.props.repo = repo;
    this.props.launchText = launchText;
    this.props.inputs = inputs;
    this.props.agent = agent;
    this.props.pause = null;
    this.touch(at);
  }

  public turn(enabled: boolean, at: Date): boolean {
    const isOn = this.runsHere && this.props.enabled;
    if (enabled === isOn) {
      return false;
    }
    if (!this.runsHere) {
      this.props.deviceId = null;
      this.props.takeOvers += 1;
      this.props.pause = null;
    }
    this.props.enabled = enabled;
    if (enabled) {
      this.props.checkedUntil = at;
    }
    this.touch(at);
    return true;
  }

  public paused(pause: AutomationPause | null, at: Date): boolean {
    if (JSON.stringify(pause) === JSON.stringify(this.props.pause)) {
      return false;
    }
    if (pause === null) {
      this.props.checkedUntil = at;
    }
    this.props.pause = pause;
    return true;
  }

  public linked(repoId: string): boolean {
    if (repoId === this.props.repo.id) {
      return false;
    }
    this.props.repo = { ...this.props.repo, id: repoId };
    return true;
  }

  public isOf({ orgId, owner }: AutomationOwner): boolean {
    return this.props.orgId === orgId && this.props.owner === owner;
  }

  public isSameAs(copy: AutomationCopy): boolean {
    return (
      sharedOf(this.props) ===
      sharedOf({
        ...copy,
        agent: this.agentAfter(copy),
        starts: startAfter(copy.starts, this.props.starts),
      })
    );
  }

  private agentAfter({
    agent,
  }: Pick<AutomationCopy, "agent">): AutomationAgent | null {
    return agent ?? this.props.agent;
  }

  public answersAs({ flow, repo }: AutomationCopy): boolean {
    return (
      flow.level === this.props.flow.level &&
      flow.name === this.props.flow.name &&
      isSameRepo(repo, this.props.repo)
    );
  }

  public received(
    copy: AutomationCopy,
    { repoId, at }: ReceivedInput,
  ): boolean {
    const ranHere = this.runsHere;
    const wasOn = ranHere && this.props.enabled;
    const before = this.props.starts;
    const starts = startAfter(copy.starts, before);
    this.props.name = copy.name;
    this.props.flow = copy.flow;
    this.props.repo = { ...copy.repo, id: repoId };
    this.props.launchText = copy.launchText;
    this.props.inputs = copy.inputs;
    this.props.agent = this.agentAfter(copy);
    this.props.starts = starts;
    this.props.enabled = copy.enabled;
    this.props.deviceId = copy.deviceId;
    this.props.takeOvers = copy.takeOvers;
    this.props.deletedAt = copy.deletedAt;
    if (!wasOn || !isSameStart(before, starts)) {
      this.props.checkedUntil = at;
    }
    if (!this.runsHere) {
      this.props.pause = null;
    }
    this.touch(copy.updatedAt);
    return this.isDeleted() || (ranHere && copy.deviceId !== null);
  }

  public leave({ orgId, owner }: AutomationOwner, at: Date): void {
    this.props.orgId = orgId;
    this.props.owner = owner;
    if (!this.runsHere) {
      this.props.deviceId = null;
      this.props.enabled = false;
    }
    this.touch(at);
  }

  public hidden(names: readonly string[], at: Date): void {
    const { values, secrets } = this.props.inputs;
    this.props.inputs = {
      values: Object.fromEntries(
        Object.entries(values).filter(([name]) => !names.includes(name)),
      ),
      secrets: [...new Set([...secrets, ...names])],
    };
    this.touch(at);
  }

  public remove(at: Date): void {
    this.props.deletedAt = at;
    this.touch(at);
  }
}
