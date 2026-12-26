import {
  KEEPS_WHATEVER_ENDED,
  SERVER_SESSION_OPERATIONS,
  serverSessionScenario,
} from "@repo/core/test-utils/server-session-scenarios";
import { serviceSuite } from "@repo/core/test-utils/service-exhaustive-suite";

const { check, signIn, signOut, unlock } = SERVER_SESSION_OPERATIONS;

serviceSuite(
  serverSessionScenario("signed in", {
    operations: [check, signOut],
    sabotages: [KEEPS_WHATEVER_ENDED],
  }),
);
serviceSuite(
  serverSessionScenario("signed in", { operations: [check, signIn] }),
);
serviceSuite(
  serverSessionScenario("kept in a locked keychain", {
    operations: [unlock, check],
  }),
);
serviceSuite(
  serverSessionScenario("kept in a locked keychain", {
    operations: [unlock, signOut],
  }),
);
