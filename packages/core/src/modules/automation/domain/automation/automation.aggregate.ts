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

type Shared = Omit<
  AutomationCopy,
  "id" | "orgId" | "owner" | "createdAt" | "updatedAt"
>;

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

function sharedOf(automation: Shared): string {
  const { flow, repo, inputs } = automation;
  return JSON.stringify({
    name: automation.name,
    flow: [flow.level, flow.name],
    repo: [repo.name, repo.remote],
    launchText: automation.launchText,
    inputs: [Object.entries(inputs.values), inputs.secrets],
    agent: agentShared(automation.agent),
    cron: automation.cron,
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

function tidied(draft: AutomationDraft): AutomationDraft {
  return {
    ...draft,
    name: draft.name.trim(),
    launchText: draft.launchText?.trim() ?? null,
    cron: draft.cron.trim().split(/\s+/u).join(" "),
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

  public get cron(): string {
    return this.props.cron;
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

  public isAsRead(read: AutomationAggregate): boolean {
    return this.updatedAt.getTime() === read.updatedAt.getTime();
  }

  public change(draft: AutomationDraft, at: Date): void {
    const { name, flow, repo, launchText, inputs, agent, cron } = tidied(draft);
    if (cron !== this.props.cron || this.props.pause !== null) {
      this.props.cron = cron;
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
      sharedOf({ ...copy, agent: this.agentAfter(copy) })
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
    const { cron } = this.props;
    this.props.name = copy.name;
    this.props.flow = copy.flow;
    this.props.repo = { ...copy.repo, id: repoId };
    this.props.launchText = copy.launchText;
    this.props.inputs = copy.inputs;
    this.props.agent = this.agentAfter(copy);
    this.props.cron = copy.cron;
    this.props.enabled = copy.enabled;
    this.props.deviceId = copy.deviceId;
    this.props.takeOvers = copy.takeOvers;
    this.props.deletedAt = copy.deletedAt;
    if (!wasOn || cron !== copy.cron) {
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
