import { join } from "node:path";

import { CODEX_ACCOUNT_PORT } from "@repo/core/modules/codex-account/adapters/codex-account/codex-account.port";
import { NodeCodexAccountAdapter } from "@repo/core/modules/codex-account/adapters/codex-account/node-codex-account.adapter";
import { CodexAccountService } from "@repo/core/modules/codex-account/codex-account.service";
import { CODEX_FOLDER_LAYOUT } from "@repo/core/modules/codex-account/domain/codex-folder/codex-folder.catalog";
import { CodexService } from "@repo/core/modules/codex/codex.service";
import {
  type AccountDisk,
  accountOnDisk,
  type SignsIn,
} from "@repo/core/test-utils/account-disk-testing";

export const CODEX_SIGN_IN_URL =
  "https://auth.openai.com/oauth/authorize?state=spec";

export const FAKE_CODEX_ACCOUNT = `#!/bin/sh
home="\${CODEX_HOME:-$HOME/.codex}"
[ -d "$home" ] || exit 1
printf '%s|%s|%s' "$PWD" "$CODEX_ACCESS_TOKEN" "$CODEX_API_KEY" > "$home/seen-$1"
if [ "$1" = "logout" ]; then
  [ -f "$home/logout-fails" ] && exit 1
  /bin/rm -f "$home/signed-in"
  exit 0
fi
[ "$1" = "app-server" ] || exit 64
echo $$ > "$home/pid"
while read -r line; do
  case "$line" in
    *'"initialize"'*) printf '{"id":1,"result":{}}\\n' ;;
    *'"account/read"'*)
      if [ -f "$home/slow" ]; then exec /bin/sleep 10; fi
      if [ -f "$home/garbage" ]; then echo "not json"; exit 0; fi
      if [ -f "$home/other-shape" ]; then echo '{"id":2,"result":{}}'; exit 0; fi
      if [ -f "$home/other-provider" ]; then
        printf '{"id":2,"result":{"account":null,"requiresOpenaiAuth":false}}\\n'
      elif [ -f "$home/signed-in" ]; then
        printf '{"id":2,"result":{"account":{"type":"chatgpt","email":"%s","planType":"plus"},"requiresOpenaiAuth":true}}\\n' "$(/bin/cat "$home/signed-in")"
      else
        printf '{"id":2,"result":{"account":null,"requiresOpenaiAuth":true}}\\n'
      fi ;;
    *'"account/login/start"'*)
      if [ -f "$home/login-refused" ]; then
        printf '{"id":2,"error":{"code":-32600,"message":"no"}}\\n'
        continue
      fi
      printf '{"id":2,"result":{"type":"chatgpt","loginId":"one","authUrl":"${CODEX_SIGN_IN_URL}"}}\\n'
      if [ -f "$home/login-hangs" ]; then exec /bin/sleep 30; fi
      if [ -f "$home/login-fails" ]; then
        printf '{"method":"account/login/completed","params":{"loginId":"one","success":false,"error":"no"}}\\n'
      else
        printf '%s' "$FAKE_EMAIL" > "$home/signed-in"
        printf '{"method":"account/login/completed","params":{"loginId":"one","success":true,"error":null}}\\n'
      fi ;;
  esac
done
`;

export function codexAccountOnDisk(
  signsIn: SignsIn,
): Promise<AccountDisk<CodexAccountService>> {
  return accountOnDisk(
    {
      service: CodexAccountService,
      layout: CODEX_FOLDER_LAYOUT,
      script: FAKE_CODEX_ACCOUNT,
      ownFolders: [".codex/sessions"],
      providers: ({ home, executable, processes, shell }) => [
        {
          provide: CODEX_ACCOUNT_PORT,
          useValue: new NodeCodexAccountAdapter({
            processes,
            shell,
            timeoutMs: 10_000,
            signInTimeoutMs: 60_000,
          }),
        },
        {
          provide: CodexService,
          useValue: {
            locate: () => Promise.resolve(executable),
            required: () => Promise.resolve(executable),
            home: () => join(home, ".codex"),
          },
        },
      ],
    },
    signsIn,
  );
}
