import { definePlugin } from "../../kit/plugin.js";
import { absenceIsNull } from "./absence-is-null.js";
import { agentIsNotNamed } from "./agent-is-not-named.js";
import { agentIsReadByCapability } from "./agent-is-read-by-capability.js";
import { declarationsBeforeFunctions } from "./declarations-before-functions.js";
import { maxParamsOutsideCallbacks } from "./max-params-outside-callbacks.js";
import { noComments } from "./no-comments.js";
import { noStaticBesideInstanceMembers } from "./no-static-beside-instance-members.js";
import { onlyProcessAdaptersSignal } from "./only-process-adapters-signal.js";
import { onlyProcessAdaptersSpawn } from "./only-process-adapters-spawn.js";
import { tsdownResolvesSourceAlone } from "./tsdown-resolves-source-alone.js";

export default definePlugin("verdikt-style", [
  noComments,
  noStaticBesideInstanceMembers,
  declarationsBeforeFunctions,
  absenceIsNull,
  agentIsNotNamed,
  agentIsReadByCapability,
  onlyProcessAdaptersSpawn,
  onlyProcessAdaptersSignal,
  maxParamsOutsideCallbacks,
  tsdownResolvesSourceAlone,
]);
