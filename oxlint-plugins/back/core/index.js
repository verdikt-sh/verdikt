import { definePlugin } from "../../kit/plugin.js";
import { agentStaysInItsFolder } from "./agent-stays-in-its-folder.js";
import { domainImportsOnlyDomain } from "./domain-imports-only-domain.js";
import { importsOnlyPublicApi } from "./imports-only-public-api.js";
import { placesDataOnlyInConfig } from "./places-data-only-in-config.js";
import { readsThePlatformOnlyInConfig } from "./reads-the-platform-only-in-config.js";

export default definePlugin("verdikt-core", [
  agentStaysInItsFolder,
  domainImportsOnlyDomain,
  importsOnlyPublicApi,
  placesDataOnlyInConfig,
  readsThePlatformOnlyInConfig,
]);
