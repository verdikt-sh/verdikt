import { join } from "node:path";

import { CLAUDE_ACCOUNT_PORT } from "@repo/core/modules/claude-account/adapters/claude-account/claude-account.port";
import { NodeClaudeAccountAdapter } from "@repo/core/modules/claude-account/adapters/claude-account/node-claude-account.adapter";
import { ClaudeAccountService } from "@repo/core/modules/claude-account/claude-account.service";
import { CLAUDE_FOLDER_LAYOUT } from "@repo/core/modules/claude-account/domain/claude-folder/claude-folder.catalog";
import { ClaudeCodeService } from "@repo/core/modules/claude-code/claude-code.service";
import {
  type AccountDisk,
  accountOnDisk,
  type SignsIn,
} from "@repo/core/test-utils/account-disk-testing";

export { CLAUDE_FOLDER_LAYOUT };

const FAKE_CLAUDE = `#!/bin/sh
if [ "$1" = "--settings" ]; then shift 2; fi
config="\${CLAUDE_CONFIG_DIR:-$HOME/.claude}"
case "$1 $2" in
  "auth login")
    "$BROWSER" "https://example.com/oauth/authorize?browser"
    printf 'visit https://example.com/oauth/authorize?manual\\n'
    read -r code
    [ "$code" = "$FAKE_CODE" ] || exit 1
    printf '%s' "$FAKE_EMAIL" > "$config/signed-in" ;;
  "auth logout") /bin/rm -f "$config/signed-in" ;;
  "auth status")
    if [ -f "$config/managed" ]; then
      printf '{"loggedIn":true,"authMethod":"api_key_helper"}'
    elif [ -f "$config/signed-in" ]; then
      printf '{"loggedIn":true,"email":"%s","subscriptionType":"max"}' "$(/bin/cat "$config/signed-in")"
    else
      printf '{"loggedIn":false}'
      exit 1
    fi ;;
esac
`;

export function claudeAccountOnDisk(
  signsIn: SignsIn,
): Promise<AccountDisk<ClaudeAccountService>> {
  return accountOnDisk(
    {
      service: ClaudeAccountService,
      layout: CLAUDE_FOLDER_LAYOUT,
      script: FAKE_CLAUDE,
      ownFolders: [".claude/projects"],
      providers: ({ root, executable, processes }) => {
        const installation = { path: executable, version: null };
        return [
          {
            provide: CLAUDE_ACCOUNT_PORT,
            useValue: new NodeClaudeAccountAdapter(processes, {
              signInFolder: join(root, ".sign-in"),
              timeoutMs: 10_000,
              signInTimeoutMs: 60_000,
              linkWaitMs: 1500,
            }),
          },
          {
            provide: ClaudeCodeService,
            useValue: {
              find: () => Promise.resolve(installation),
              required: () => Promise.resolve(installation),
            },
          },
        ];
      },
    },
    signsIn,
  );
}
