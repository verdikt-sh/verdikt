import { Entity } from "@repo/core/libs/ddd/entity.base";
import type {
  AutomationDraft,
  AutomationFlow,
  AutomationInputs,
  AutomationOwner,
  AutomationPause,
  AutomationRepo,
} from "@repo/core/modules/automation/domain/automation/automation.types";

interface AutomationProps extends AutomationDraft, AutomationOwner {
  enabled: boolean;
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
        checkedUntil: at,
        pause: null,
        deletedAt: null,
      },
      createdAt: at,
      updatedAt: at,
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

  public get cron(): string {
    return this.props.cron;
  }

  public get enabled(): boolean {
    return this.props.enabled;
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
    const { name, flow, repo, launchText, inputs, cron } = tidied(draft);
    if (cron !== this.props.cron || this.props.pause !== null) {
      this.props.cron = cron;
      this.props.checkedUntil = at;
    }
    this.props.name = name;
    this.props.flow = flow;
    this.props.repo = repo;
    this.props.launchText = launchText;
    this.props.inputs = inputs;
    this.props.pause = null;
    this.touch(at);
  }

  public turn(enabled: boolean, at: Date): boolean {
    if (enabled === this.props.enabled) {
      return false;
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

  public hidden(names: readonly string[]): void {
    const { values, secrets } = this.props.inputs;
    this.props.inputs = {
      values: Object.fromEntries(
        Object.entries(values).filter(([name]) => !names.includes(name)),
      ),
      secrets: [...new Set([...secrets, ...names])],
    };
  }

  public remove(at: Date): void {
    this.props.deletedAt = at;
    this.touch(at);
  }
}
