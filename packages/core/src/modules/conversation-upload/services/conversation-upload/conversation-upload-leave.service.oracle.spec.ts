import { serviceSuite } from "@repo/core/test-utils/service-exhaustive-suite";
import {
  HEARS_NO_LEAVE,
  UPLOAD_LEAVE_OPERATIONS,
  uploadLeaveScenario,
} from "@repo/core/test-utils/upload-leave-scenarios";

const { keep, leave, check } = UPLOAD_LEAVE_OPERATIONS;

serviceSuite(
  uploadLeaveScenario({
    operations: [keep, leave],
    sabotages: [HEARS_NO_LEAVE],
  }),
);
serviceSuite(uploadLeaveScenario({ operations: [keep, check] }));
