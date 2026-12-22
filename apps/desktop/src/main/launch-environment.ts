import type { ReleaseChannel } from "@repo/host/host-protocol";

import { isShippedChannel } from "./channel.js";

const VERDIKT_PREFIX = "VERDIKT_";

const SHIPPED_VARIABLES: readonly string[] = [
  "VERDIKT_DISABLE_UPDATES",
  "VERDIKT_SHELL_ENV",
];

export function keepShippedVariables(
  env: NodeJS.ProcessEnv,
  channel: ReleaseChannel,
): void {
  if (!isShippedChannel(channel)) {
    return;
  }
  for (const name of Object.keys(env)) {
    if (name.startsWith(VERDIKT_PREFIX) && !SHIPPED_VARIABLES.includes(name)) {
      Reflect.deleteProperty(env, name);
    }
  }
}
