import type { AgentTokenSource } from "@repo/core/modules/agent-provider/adapters/agent-provider/agent-provider.port";

export const CODEX_TOKEN_SOURCE = Symbol("CODEX_TOKEN_SOURCE");

export type CodexTokenSourcePort = AgentTokenSource;
