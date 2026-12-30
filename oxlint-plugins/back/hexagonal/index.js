import { definePlugin } from "../../kit/plugin.js";
import { adapterImplementsItsPort } from "./adapter-implements-its-port.js";
import { clientWrapsAnOutsideDependency } from "./client-wraps-an-outside-dependency.js";
import { onlyAnAdapterReadsTheClock } from "./only-an-adapter-reads-the-clock.js";
import { onlyWiringImportsConcreteAdapters } from "./only-wiring-imports-concrete-adapters.js";
import { outsideLibrariesStayInAdapters } from "./outside-libraries-stay-in-adapters.js";
import { portDeclaresAnInjectionToken } from "./port-declares-an-injection-token.js";
import { realAdapterHasAFake } from "./real-adapter-has-a-fake.js";

export default definePlugin("verdikt-hexagonal", [
  adapterImplementsItsPort,
  portDeclaresAnInjectionToken,
  onlyWiringImportsConcreteAdapters,
  clientWrapsAnOutsideDependency,
  realAdapterHasAFake,
  outsideLibrariesStayInAdapters,
  onlyAnAdapterReadsTheClock,
]);
