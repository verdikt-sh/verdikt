import { archiveScenario } from "@repo/core/test-utils/archive-restore-scenario";
import { serviceSuite } from "@repo/core/test-utils/service-exhaustive-suite";

serviceSuite(archiveScenario(["faults", "orders"]));
