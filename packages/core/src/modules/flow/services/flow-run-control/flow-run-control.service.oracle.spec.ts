import { landingScenario } from "@repo/core/test-utils/flow-landing-scenarios";
import { serviceSuite } from "@repo/core/test-utils/service-exhaustive-suite";

serviceSuite(landingScenario("stop"));
serviceSuite(landingScenario("pause"));
serviceSuite(landingScenario("skip"));
serviceSuite(landingScenario("end"));
serviceSuite(landingScenario("again"));
