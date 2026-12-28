import type { AgentTokenSource } from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";

export const GROK_TOKEN_SOURCE = Symbol("GROK_TOKEN_SOURCE");

export type GrokTokenSourcePort = AgentTokenSource;
