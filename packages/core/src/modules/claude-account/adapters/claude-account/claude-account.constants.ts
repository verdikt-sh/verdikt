import {
  OUTSIDE_SIGN_INS,
  signInSettingsOf,
} from "@repo/core/modules/claude-code/claude-code.service";

export function accountEnvironment({
  folder,
  own,
}: {
  folder: string;
  own: boolean;
}): Record<string, string> {
  return own ? {} : { CLAUDE_CONFIG_DIR: folder, ...OUTSIDE_SIGN_INS };
}

export function accountArgs(
  env: Readonly<Record<string, string>>,
  args: readonly string[],
): string[] {
  const settings = signInSettingsOf(env);
  return Object.keys(settings).length === 0
    ? [...args]
    : ["--settings", JSON.stringify(settings), ...args];
}

export const CLAUDE_ACCOUNT_TIMEOUT_MS = 5000;

export const SIGN_IN_TIMEOUT_MS = 600_000;

export const SIGN_IN_LINK_WAIT_MS = 3000;

export const SIGN_IN_LINK_POLL_MS = 100;

export const SIGN_IN_FOLDER = ".sign-in";

export const LINK_RECORDER_FILE = "record-link";

export const SIGN_IN_LINK_FILE_ENV = "VERDIKT_SIGN_IN_LINK_FILE";

export const MANUAL_URL = /https:\/\/\S+\/oauth\/authorize\?\S+/u;

export const LINK_RECORDER_SCRIPT = `#!/bin/sh
printf '%s\\n' "$1" >> "$${SIGN_IN_LINK_FILE_ENV}"
`;
