import { Injectable } from "@nestjs/common";
import { AgentProviderService } from "@repo/core/modules/agent-provider/agent-provider.service";
import { AgentCannotPlayStepException } from "@repo/core/modules/agent-provider/domain/agent/agent.exceptions";
import type { SessionAggregate } from "@repo/core/modules/session/domain/session/session.aggregate";

@Injectable()
export class EarlierStepService {
  public constructor(private readonly agents: AgentProviderService) {}

  public requireReadable(
    earlier: SessionAggregate,
    created: SessionAggregate,
  ): void {
    this.requireSameAgent(earlier, created);
    this.requireTold(earlier);
  }

  private requireSameAgent(
    earlier: SessionAggregate,
    created: SessionAggregate,
  ): void {
    if (earlier.agent !== created.agent) {
      const [from, by] = [earlier, created].map(
        ({ agent }) => this.agents.find(agent)?.description.shortLabel ?? agent,
      );
      throw new AgentCannotPlayStepException(
        `The conversation this step goes on from is one of ${from}, which ${by} cannot read: give both steps the same agent, or this one session: new.`,
      );
    }
  }

  private requireTold(earlier: SessionAggregate): void {
    const agent = this.agents.find(earlier.agent);
    const isKnown =
      earlier.conversationFile !== null ||
      earlier.conversationId === earlier.resumedConversationId;
    if (agent?.sessions?.conversation?.namedBy === "agent" && !isKnown) {
      throw new AgentCannotPlayStepException(
        `${agent.description.shortLabel} did not tell Verdikt which conversation the step before had, so this step cannot go on from it. Run the flow again, or give this step session: new.`,
      );
    }
  }
}
