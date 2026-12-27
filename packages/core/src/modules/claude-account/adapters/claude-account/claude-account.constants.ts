const OUTSIDE_SIGN_INS = {
  ANTHROPIC_API_KEY: "",
  ANTHROPIC_AUTH_TOKEN: "",
  CLAUDE_CODE_OAUTH_TOKEN: "",
} as const;

export function accountEnvironment({
  folder,
  own,
}: {
  folder: string;
  own: boolean;
}): Record<string, string> {
  return own ? {} : { CLAUDE_CONFIG_DIR: folder, ...OUTSIDE_SIGN_INS };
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
