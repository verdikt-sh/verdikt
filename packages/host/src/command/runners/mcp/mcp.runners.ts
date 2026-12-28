import type { RunnersOf } from "@repo/host/command/command-plan";
import { McpSignInRunner } from "@repo/host/command/runners/mcp/mcp-sign-in.runner";

export const mcpRunners: RunnersOf<"mcp"> = {
  "mcp sign-in": new McpSignInRunner(),
};
