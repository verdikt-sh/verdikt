import { stepStartScenario } from "@repo/core/test-utils/flow-step-start-scenarios";
import { serviceSuite } from "@repo/core/test-utils/service-exhaustive-suite";

serviceSuite(stepStartScenario("skill"));
serviceSuite(stepStartScenario("script"));
serviceSuite(stepStartScenario("lanes"));
serviceSuite(stepStartScenario("child"));
serviceSuite(stepStartScenario("resolve"));
