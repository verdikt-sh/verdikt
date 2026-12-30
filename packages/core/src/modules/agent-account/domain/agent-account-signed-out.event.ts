import type { AgentName } from "@repo/core/modules/agent-account/domain/agent-account.catalog";

export class AgentAccountSignedOutEvent {
  public constructor(
    public readonly props: {
      accountId: string;
      provider: AgentName;
      email: string | null;
    },
  ) {}
}
