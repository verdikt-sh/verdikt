import { Query } from "@nestjs/cqrs";
import type { TriggerTool } from "@repo/core/modules/tool/services/tool-trigger/tool-trigger.service";

export class ListTriggerToolsQuery extends Query<TriggerTool[]> {}
