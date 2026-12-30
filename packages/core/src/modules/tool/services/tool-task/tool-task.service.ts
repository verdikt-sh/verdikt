import { Injectable } from "@nestjs/common";
import type { ToolCaller } from "@repo/core/modules/tool/domain/tool-call/tool-call.types";
import type { Label } from "@repo/sdk/label";

export interface TaskTeller {
  isOn: (taskId: string) => Promise<boolean>;
  isArchived: (taskId: string) => Promise<boolean>;
  startedAt: (taskId: string) => Promise<Date | null>;
}

export interface SpaceTeller {
  shown: () => Promise<string | null>;
  orgOf: (taskId: string) => Promise<string | null>;
  spacesOf: (
    orgIds: readonly string[],
  ) => Promise<ReadonlyMap<string, string | null>>;
}

export type TaskLabelsTeller = (taskId: string) => Promise<readonly Label[]>;

@Injectable()
export class ToolTaskService {
  private teller: TaskTeller = {
    isOn: () => Promise.resolve(true),
    isArchived: () => Promise.resolve(false),
    startedAt: () => Promise.resolve(null),
  };

  private labelsTeller: TaskLabelsTeller = () => Promise.resolve([]);

  private spaceTeller: SpaceTeller = {
    shown: () => Promise.resolve(null),
    orgOf: () => Promise.resolve(null),
    spacesOf: () => Promise.resolve(new Map()),
  };

  public tellTasksWith(teller: TaskTeller): void {
    this.teller = teller;
  }

  public tellSpacesWith(teller: SpaceTeller): void {
    this.spaceTeller = teller;
  }

  public tellLabelsWith(labelsOf: TaskLabelsTeller): void {
    this.labelsTeller = labelsOf;
  }

  public isOn(taskId: string): Promise<boolean> {
    return this.teller.isOn(taskId);
  }

  public startedAt(taskId: string): Promise<Date | null> {
    return this.teller.startedAt(taskId);
  }

  public async isKnownArchived(taskId: string): Promise<boolean> {
    try {
      return await this.teller.isArchived(taskId);
    } catch {
      return false;
    }
  }

  public orgOfCaller(caller: ToolCaller): Promise<string | null> {
    return caller.kind === "person"
      ? this.spaceTeller.shown()
      : this.spaceTeller.orgOf(caller.taskId);
  }

  public orgOf(taskId: string): Promise<string | null> {
    return this.spaceTeller.orgOf(taskId);
  }

  public async spacesOf(
    orgIds: readonly (string | null)[],
  ): Promise<ReadonlyMap<string | null, string | null>> {
    const named = [...new Set(orgIds.filter((orgId) => orgId !== null))];
    const spaces =
      named.length === 0
        ? new Map<string, string | null>()
        : await this.spaceTeller.spacesOf(named);
    return new Map<string | null, string | null>([
      [null, null],
      ...named.map((orgId): [string, string | null] => [
        orgId,
        spaces.get(orgId) ?? null,
      ]),
    ]);
  }

  public async spaceOf(orgId: string | null): Promise<string | null> {
    return (await this.spacesOf([orgId])).get(orgId) ?? null;
  }

  public labelsOf(taskId: string): Promise<readonly Label[]> {
    return this.labelsTeller(taskId);
  }
}
