import { HOOK_TIMEOUT_MS } from "@repo/core/modules/session/adapters/agent-plugin/agent-command-script.template";
import {
  HOOK_TOKEN_VARIABLE,
  HOOK_URL_VARIABLE,
} from "@repo/core/modules/session/domain/session/session.types";

const RECEIVER = "http://127.0.0.1:";

export const SYSTEM_CURL = "/usr/bin/curl";

export const AGENT_COMMAND_HOOK = `posted_by_curl() {
  set +x
  set -- "$1" "\${${HOOK_URL_VARIABLE}#${RECEIVER}}"
  case "$1" in "" | *[!A-Za-z]*) return 1 ;; esac
  case "$2" in "" | *[!0-9]*) return 1 ;; esac
  case "$${HOOK_TOKEN_VARIABLE}" in "" | *[!A-Za-z0-9_-]*) return 1 ;; esac
  [ -x ${SYSTEM_CURL} ] && [ -e /dev/fd/0 ] || return 1
  {
    {
      echo "url = \\"${RECEIVER}$2/hook/$1\\""
      echo "header = \\"Authorization: Bearer $${HOOK_TOKEN_VARIABLE}\\""
    } | LC_ALL=C ${SYSTEM_CURL} -q -s --noproxy '*' -m ${String(HOOK_TIMEOUT_MS / 1000)} -H 'Content-Type: application/json' -H 'Expect:' -K /dev/fd/3 --data-binary @- 3<&0 0<&4 4<&-
  } 4<&0 >/dev/null 2>&1
  case $? in 1 | 2 | 26 | ???) return 1 ;; esac
}
if [ "$1" = hook ] && posted_by_curl "$2" 2>/dev/null; then exit 0; fi`;
