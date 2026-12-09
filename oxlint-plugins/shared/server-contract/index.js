import { definePlugin } from "../../kit/plugin.js";
import { enumToleratesNewValues } from "./enum-tolerates-new-values.js";
import { procedureDeclaresRouteAndOutput } from "./procedure-declares-route-and-output.js";
import { schemaStaysDescribable } from "./schema-stays-describable.js";

export default definePlugin("verdikt-server-contract", [
  schemaStaysDescribable,
  procedureDeclaresRouteAndOutput,
  enumToleratesNewValues,
]);
