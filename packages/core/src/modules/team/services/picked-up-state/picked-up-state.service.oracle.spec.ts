import {
  FOLLOWS_NOTHING,
  FORGETS_NOTHING,
  MEMBER_TASK_OPERATIONS,
  memberTaskScenario,
} from "@repo/core/test-utils/member-task-scenarios";
import { serviceSuite } from "@repo/core/test-utils/service-exhaustive-suite";

const { pickUp, putDown, archive, leave, session } = MEMBER_TASK_OPERATIONS;

serviceSuite(
  memberTaskScenario("shared", {
    operations: [pickUp, archive],
    sabotages: [FOLLOWS_NOTHING],
  }),
);
serviceSuite(memberTaskScenario("shared", { operations: [pickUp, leave] }));
serviceSuite(
  memberTaskScenario("picked up", {
    operations: [putDown, leave],
    sabotages: [FORGETS_NOTHING],
  }),
);
serviceSuite(
  memberTaskScenario("picked up", { operations: [putDown, archive] }),
);
serviceSuite(
  memberTaskScenario("picked up", { operations: [session, archive] }),
);
serviceSuite(memberTaskScenario("put down", { operations: [pickUp, leave] }));
serviceSuite(memberTaskScenario("put down", { operations: [pickUp, archive] }));
serviceSuite(
  memberTaskScenario("picked up", { operations: [session, putDown] }),
);
serviceSuite(memberTaskScenario("picked up", { operations: [session, leave] }));
