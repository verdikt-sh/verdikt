import type { AgentTokenSource } from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";

export const CLAUDE_TOKEN_SOURCE = Symbol("CLAUDE_TOKEN_SOURCE");

export type ClaudeTokenSourcePort = AgentTokenSource;
