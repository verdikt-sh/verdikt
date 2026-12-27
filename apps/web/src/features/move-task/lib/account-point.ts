import type { AgentAccountOverview } from "@repo/sdk/agent-account";
import { CircleUser } from "lucide-react";

import type { DialogPoint } from "~/components/dialog-points";
import {
  accountName,
  accountOfSpace,
  hasSeveralAccounts,
} from "~/lib/agent-accounts";
import type { Space } from "~/lib/in-space";

export function accountPointOf(
  overview: AgentAccountOverview | null,
  { from, to, name }: { from: Space; to: Space; name: string },
): DialogPoint | null {
  if (!hasSeveralAccounts(overview)) {
    return null;
  }
  const next = accountOfSpace(overview, to);
  if (next === null) {
    return {
      icon: CircleUser,
      text: `At the next start, Verdikt asks which account ${name} uses. The conversations come along.`,
    };
  }
  return next.id === accountOfSpace(overview, from)?.id
    ? null
    : {
        icon: CircleUser,
        text: `From their next start, its sessions use ${accountName(next)}, the account of ${name}. Their conversations come along.`,
      };
}
