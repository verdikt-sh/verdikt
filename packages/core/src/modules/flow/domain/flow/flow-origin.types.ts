import type { FlowSource } from "@repo/core/modules/flow/domain/flow/flow.types";
import type { McpDeclarations } from "@repo/core/modules/mcp-server/domain/mcp-server/mcp-server.types";
import type { SkillShelf } from "@repo/core/modules/skill/domain/skill/skill-version.types";

export interface FlowOrigin {
  source: FlowSource | null;
  dir: string;
  commit: string | null;
  servers: McpDeclarations;
  skills: string[];
  shelves: SkillShelf[];
}
