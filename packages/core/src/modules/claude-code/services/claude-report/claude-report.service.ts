import { Injectable } from "@nestjs/common";
import type {
  AgentReport,
  AgentStatus,
} from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";
import { hookFactsOf } from "@repo/core/modules/claude-code/adapters/claude-code/hook-body.mapper";
import { agentEventOf } from "@repo/core/modules/claude-code/adapters/claude-code/hook-event.mapper";
import { ClaudeAskDomainService } from "@repo/core/modules/claude-code/domain/services/claude-ask/claude-ask.domain-service";

@Injectable()
export class ClaudeReportService implements AgentStatus {
  public constructor(private readonly asks: ClaudeAskDomainService) {}

  public read(event: string, body: unknown): AgentReport {
    return {
      event: agentEventOf(event),
      facts: hookFactsOf(body),
      ask: this.asks.askOf(event, body),
      stop: this.asks.stopOf(body),
    };
  }
}
