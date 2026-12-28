import { Injectable } from "@nestjs/common";
import type { Label } from "@repo/sdk/label";

export const TASK_VARIABLE = "VERDIKT_TASK";
export const TASK_LABELS_VARIABLE = "VERDIKT_TASK_LABELS";

@Injectable()
export class ToolTaskEnvironmentDomainService {
  public environmentOf(
    taskId: string,
    labels: readonly Label[],
  ): Record<string, string> {
    return {
      [TASK_VARIABLE]: taskId,
      [TASK_LABELS_VARIABLE]: JSON.stringify(
        Object.fromEntries(labels.map(({ key, value }) => [key, value])),
      ),
    };
  }
}
