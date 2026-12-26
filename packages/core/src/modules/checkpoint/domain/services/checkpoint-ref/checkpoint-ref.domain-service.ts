import { Injectable } from "@nestjs/common";
import type {
  RunPlace,
  StepPlace,
} from "@repo/core/modules/checkpoint/domain/checkpoint/checkpoint.types";

const LAST = "last";
const SWITCH = "switch";

@Injectable()
export class CheckpointRefDomainService {
  public allOf(taskId: string): string[] {
    return [this.ofTask(taskId), this.replacedOf(taskId)];
  }

  public ofTask(taskId: string): string {
    return `refs/verdikt/checkpoints/${taskId}/`;
  }

  public ofRun({ taskId, runKey }: RunPlace): string {
    return `${this.ofTask(taskId)}${runKey}/`;
  }

  public before({ seq, ...run }: StepPlace): string {
    return `${this.ofRun(run)}${String(seq)}`;
  }

  public last(run: RunPlace): string {
    return `${this.ofRun(run)}${LAST}`;
  }

  public switchOf(taskId: string): string {
    return `${this.ofTask(taskId)}${SWITCH}`;
  }

  public replaced(taskId: string, commit: string): string {
    return `${this.replacedOf(taskId)}${commit}`;
  }

  public placeOf(
    taskId: string,
    ref: string,
  ): { runKey: string; seq: number | null } | null {
    const [runKey = "", name = null] = ref
      .slice(this.ofTask(taskId).length)
      .split("/");
    return name === null
      ? null
      : { runKey, seq: this.seqOf({ taskId, runKey }, ref) };
  }

  public seqOf(run: RunPlace, ref: string): number | null {
    const name = ref.slice(this.ofRun(run).length);
    return name === LAST ? null : Number(name);
  }

  private replacedOf(taskId: string): string {
    return `refs/verdikt/replaced/${taskId}/`;
  }
}
