import { join } from "node:path";

import { GROK_ACCOUNT_PORT } from "@repo/core/modules/grok-account/adapters/grok-account/grok-account.port";
import { NodeGrokAccountAdapter } from "@repo/core/modules/grok-account/adapters/grok-account/node-grok-account.adapter";
import { GROK_FOLDER_LAYOUT } from "@repo/core/modules/grok-account/domain/grok-folder/grok-folder.catalog";
import { GrokAccountService } from "@repo/core/modules/grok-account/grok-account.service";
import { GrokService } from "@repo/core/modules/grok/grok.service";
import {
  type AccountDisk,
  accountOnDisk,
  type SignsIn,
} from "@repo/core/test-utils/account-disk-testing";

export const GROK_SIGN_IN_URL = "https://auth.x.ai/oauth2/authorize?state=spec";

export const FAKE_GROK_ACCOUNT = `#!/bin/sh
home="\${GROK_HOME:-$HOME/.grok}"
printf '%s|%s|%s' "$PWD" "$XAI_API_KEY" "$GROK_LOGIN_DEVICE_FLOW" > "$home/seen-$1"
case "$1" in
  whoami)
    if [ -f "$home/slow" ]; then exec /bin/sleep 10; fi
    if [ -f "$home/garbage" ]; then echo "not json"; exit 0; fi
    if [ -f "$home/other-shape" ]; then echo '{"status":"ok"}'; exit 0; fi
    if [ -f "$home/signed-in" ]; then
      printf '{"isAuthenticated":true,"userInfo":{"email":"%s"}}' "$(/bin/cat "$home/signed-in")"
    else
      printf '{"isAuthenticated":false}'
    fi ;;
  login)
    echo $$ > "$home/pid"
    [ -f "$home/login-refused" ] && exit 1
    printf 'Opening your browser. If it does not open, visit:\\n  %s\\n' "${GROK_SIGN_IN_URL}" >&2
    if [ -f "$home/login-hangs" ]; then exec /bin/sleep 30; fi
    if [ -f "$home/login-fails" ]; then exit 1; fi
    printf '%s' "$FAKE_EMAIL" > "$home/signed-in" ;;
  logout)
    [ -f "$home/logout-fails" ] && exit 1
    /bin/rm -f "$home/signed-in" ;;
  *) exit 64 ;;
esac
`;

export function grokAccountOnDisk(
  signsIn: SignsIn,
): Promise<AccountDisk<GrokAccountService>> {
  return accountOnDisk(
    {
      service: GrokAccountService,
      layout: GROK_FOLDER_LAYOUT,
      script: FAKE_GROK_ACCOUNT,
      ownFolders: [".grok/agent-host/projects", ".grok/agent-host/sessions"],
      providers: ({ home, executable, processes }) => [
        {
          provide: GROK_ACCOUNT_PORT,
          useValue: new NodeGrokAccountAdapter({
            processes,
            timeoutMs: 10_000,
            signInTimeoutMs: 60_000,
          }),
        },
        {
          provide: GrokService,
          useValue: {
            locate: () => Promise.resolve(executable),
            required: () => Promise.resolve(executable),
            home: () => join(home, ".grok"),
          },
        },
      ],
    },
    signsIn,
  );
}
