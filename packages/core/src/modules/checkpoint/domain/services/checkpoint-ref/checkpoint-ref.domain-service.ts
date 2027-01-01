import { Injectable } from "@nestjs/common";
import type {
  RunPlace,
  StepPlace,
} from "@repo/core/modules/checkpoint/domain/checkpoint/checkpoint.types";
import {
  ARCHIVED_REFS,
  REPLACED_REFS,
} from "@repo/core/modules/worktree/domain/worktree/worktree.types";

export const VERDIKT_REFS = "refs/verdikt/";

const CHECKPOINT_REFS = "refs/verdikt/checkpoints";
const LAST = "last";
const SWITCH = "switch";

export interface CodeKept {
  taskId: string;
  kind: "run-code" | "uncommitted-files";
}

const KINDS_OF_REFS = {
  [CHECKPOINT_REFS]: "run-code",
  [ARCHIVED_REFS]: "uncommitted-files",
  [REPLACED_REFS]: "uncommitted-files",
} as const;

@Injectable()
export class CheckpointRefDomainService {
  public allOf(taskId: string): string[] {
    return [this.ofTask(taskId), this.replacedOf(taskId)];
  }

  public keptOf({ taskId, kind }: CodeKept): string[] {
    return kind === "run-code"
      ? [this.ofTask(taskId)]
      : [`${ARCHIVED_REFS}/${taskId}`, this.replacedOf(taskId)];
  }

  public keptBy(ref: string): CodeKept | null {
    for (const [refs, kind] of Object.entries(KINDS_OF_REFS)) {
      const taskId = ref.startsWith(`${refs}/`)
        ? ref.slice(refs.length + 1).split("/")[0]
        : "";
      if (taskId !== undefined && taskId !== "") {
        return { taskId, kind };
      }
    }
    return null;
  }

  public ofTask(taskId: string): string {
    return `${CHECKPOINT_REFS}/${taskId}/`;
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
    return `${REPLACED_REFS}/${taskId}/`;
  }
}
