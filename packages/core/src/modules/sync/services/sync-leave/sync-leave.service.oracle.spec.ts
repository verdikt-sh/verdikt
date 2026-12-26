import { serviceSuite } from "@repo/core/test-utils/service-exhaustive-suite";
import {
  leaveScenario,
  WITHOUT_TURNS,
  WRITINGS,
} from "@repo/core/test-utils/sync-leave-scenarios";

const { reply, thread, task, rename, document, move } = WRITINGS;

serviceSuite(leaveScenario({ reply }, [WITHOUT_TURNS.comments]));
serviceSuite(leaveScenario({ thread }, [WITHOUT_TURNS.comments]));
serviceSuite(leaveScenario({ task }, [WITHOUT_TURNS.tasks]));
serviceSuite(leaveScenario({ rename }));
serviceSuite(leaveScenario({ document }, [WITHOUT_TURNS.documents]));
serviceSuite(leaveScenario({ move }, [WITHOUT_TURNS.tasks]));
serviceSuite(leaveScenario({ reply, task }));
