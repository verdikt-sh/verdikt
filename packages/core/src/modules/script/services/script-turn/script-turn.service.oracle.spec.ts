import { serviceSuite } from "@repo/core/test-utils/service-exhaustive-suite";
import {
  REAPS_NO_SESSION,
  taskRunScenario,
} from "@repo/core/test-utils/task-run-scenarios";
import { TASK_RUN_OPERATIONS } from "@repo/core/test-utils/task-run-testing";

const { create, open, turnOff, turnOn, archive, end } = TASK_RUN_OPERATIONS;

serviceSuite(
  taskRunScenario("with claude running", {
    operations: [turnOff, end],
  }),
);
serviceSuite(
  taskRunScenario("on", {
    operations: [open, turnOff],
    sabotages: [REAPS_NO_SESSION],
  }),
);
serviceSuite(taskRunScenario("on", { operations: [open, archive] }));
serviceSuite(taskRunScenario("off", { operations: [turnOn, archive] }));
serviceSuite(taskRunScenario("off", { operations: [turnOn, turnOff] }));
serviceSuite(taskRunScenario("not created", { operations: [create, turnOff] }));
