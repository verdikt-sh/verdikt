import type { AgentName } from "@repo/core/modules/session/domain/session/agent.catalog";
import type {
  SessionEffort,
  StepConversation,
} from "@repo/core/modules/session/domain/session/session.types";

export interface StepStart {
  seq: number;
  title: string | null;
  prompt: string;
  model: string;
  effort: SessionEffort;
  instruction: string | null;
  conversation: StepConversation;
  environment: Record<string, string>;
  agent: AgentName;
}
