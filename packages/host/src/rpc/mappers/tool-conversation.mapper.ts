import { WriteToolCommand } from "@repo/core/modules/task/commands/write-tool/write-tool.command";
import type { WriteToolInput } from "@repo/sdk/task";

export function toWriteToolCommand(input: WriteToolInput): WriteToolCommand {
  return new WriteToolCommand({
    id: input.id,
    repoId: input.repoId,
    name: input.name,
    purpose: input.purpose,
    request: input.request,
    session: {
      id: input.session.id,
      agent: input.session.agent ?? null,
      model: input.session.model,
      effort: input.session.effort,
      permissionMode: input.session.permissionMode,
      fastMode: input.session.fastMode,
    },
  });
}
