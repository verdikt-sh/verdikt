import type { SecretPlace } from "@repo/sdk";

import { THIS_DEVICE } from "~/lib/secret-place";

export const SECRET_KEEPING = {
  keychain: {
    note: `encrypted by ${THIS_DEVICE.keyring}`,
    kept: `Kept on ${THIS_DEVICE.device}, encrypted by ${THIS_DEVICE.keyring}.`,
  },
  file: {
    note: "in secrets.env, plain text, readable by you only",
    kept: "Kept in secrets.env, in plain text, readable by you only. A secret input typed when a flow starts is kept in flow-run-inputs.json, next to it, as long as its run exists.",
  },
} as const satisfies Record<SecretPlace, { note: string; kept: string }>;
