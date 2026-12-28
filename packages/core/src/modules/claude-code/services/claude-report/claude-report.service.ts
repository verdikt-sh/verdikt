import { Injectable } from "@nestjs/common";
import type {
  AgentEvent,
  AgentReport,
  AgentStatus,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import {
  agentEventOf,
  claudeEventNamesOf,
} from "@repo/core/modules/claude-code/adapters/claude-code/agent-event.mapper";
import { hookFactsOf } from "@repo/core/modules/claude-code/adapters/claude-code/hook-body.mapper";
import { ClaudeAskDomainService } from "@repo/core/modules/claude-code/domain/services/claude-ask/claude-ask.domain-service";

@Injectable()
export class ClaudeReportService implements AgentStatus {
  public constructor(private readonly asks: ClaudeAskDomainService) {}

  public namesOf(event: AgentEvent): readonly string[] {
    return claudeEventNamesOf(event);
  }

  public read(event: string, body: unknown): AgentReport {
    const ask = this.asks.askOf(event, body);
    return {
      event: agentEventOf(event),
      facts: { ...hookFactsOf(body), asksUser: ask !== null },
      ask,
      stop: this.asks.stopOf(body),
    };
  }
}
