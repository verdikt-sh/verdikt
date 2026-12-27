import { Injectable } from "@nestjs/common";

export interface TaskTeller {
  isOn: (taskId: string) => Promise<boolean>;
  isArchived: (taskId: string) => Promise<boolean>;
}

@Injectable()
export class ToolTaskService {
  private teller: TaskTeller = {
    isOn: () => Promise.resolve(true),
    isArchived: () => Promise.resolve(false),
  };

  public tellTasksWith(teller: TaskTeller): void {
    this.teller = teller;
  }

  public isOn(taskId: string): Promise<boolean> {
    return this.teller.isOn(taskId);
  }

  public async isKnownArchived(taskId: string): Promise<boolean> {
    try {
      return await this.teller.isArchived(taskId);
    } catch {
      return false;
    }
  }
}
