import { definePlugin } from "../../kit/plugin.js";
import { importsOnlyPublicApi } from "./imports-only-public-api.js";
import { readsThePlatformOnlyInConfig } from "./reads-the-platform-only-in-config.js";

export default definePlugin("verdikt-core", [
  importsOnlyPublicApi,
  readsThePlatformOnlyInConfig,
]);
