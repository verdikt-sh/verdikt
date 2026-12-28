import {
  TASK_LABELS_VARIABLE,
  TASK_VARIABLE,
  ToolTaskEnvironmentDomainService,
} from "@repo/core/modules/tool/domain/services/tool-task-environment/tool-task-environment.domain-service";
import { describe, expect, it } from "vitest";

const environment = new ToolTaskEnvironmentDomainService();

describe("ToolTaskEnvironmentDomainService", () => {
  it("names the task and gives its labels as one JSON object", () => {
    const told = environment.environmentOf("task-1", [
      { key: "client", value: "t-leclerc" },
      { key: "urgent", value: null },
    ]);

    expect(told).toStrictEqual({
      [TASK_VARIABLE]: "task-1",
      [TASK_LABELS_VARIABLE]: '{"client":"t-leclerc","urgent":null}',
    });
  });

  it("gives an empty object to a task without a label", () => {
    expect(environment.environmentOf("task-1", [])).toStrictEqual({
      VERDIKT_TASK: "task-1",
      VERDIKT_TASK_LABELS: "{}",
    });
  });
});
