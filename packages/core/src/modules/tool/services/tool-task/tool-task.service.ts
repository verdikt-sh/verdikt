import { Injectable } from "@nestjs/common";
import type { Label } from "@repo/sdk/label";

export interface TaskTeller {
  isOn: (taskId: string) => Promise<boolean>;
  isArchived: (taskId: string) => Promise<boolean>;
  startedAt: (taskId: string) => Promise<Date | null>;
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

  public tellTasksWith(teller: TaskTeller): void {
    this.teller = teller;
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

  public labelsOf(taskId: string): Promise<readonly Label[]> {
    return this.labelsTeller(taskId);
  }
}
