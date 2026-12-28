import { ChangeFlowCommand } from "@repo/core/modules/task/commands/change-flow/change-flow.command";
import { NewFlowCommand } from "@repo/core/modules/task/commands/new-flow/new-flow.command";
import type { ChangeFlowInput, NewFlowInput } from "@repo/sdk/task";

export function toChangeFlowCommand(input: ChangeFlowInput): ChangeFlowCommand {
  return new ChangeFlowCommand({
    id: input.id,
    flowId: input.flowId,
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

export function toNewFlowCommand(input: NewFlowInput): NewFlowCommand {
  return new NewFlowCommand({
    id: input.id,
    repoId: input.repoId,
    level: input.level,
    name: input.name,
    from: input.from,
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
