import { SignInFlowServerCommand } from "@repo/core/modules/flow/commands/sign-in-flow-server/sign-in-flow-server.command";
import type { McpSignInStart } from "@repo/core/modules/flow/flow.service";
import { GetFlowSignInQuery } from "@repo/core/modules/flow/queries/get-flow-sign-in/get-flow-sign-in.query";
import type {
  ServerSignIn,
  ServerSignInSettled,
  SignInServerAgainInput,
  SignInServerInput,
} from "@repo/sdk";

export function toSignInFlowServerCommand(
  input: SignInServerInput,
): SignInFlowServerCommand {
  return new SignInFlowServerCommand({
    start: {
      repoId: input.repoId,
      prompt: input.prompt,
      inputs: input.inputs === null ? null : { ...input.inputs },
      from: input.from,
      choices: {
        model: input.model,
        effort: input.effort,
        permissionMode: input.permissionMode,
        fastMode: input.fastMode,
      },
      startRef: input.startRef,
      taskId: input.taskId,
    },
    server: input.server,
  });
}

export function toGetFlowSignInQuery(
  input: SignInServerInput,
): GetFlowSignInQuery {
  return new GetFlowSignInQuery({
    start: {
      repoId: input.repoId,
      prompt: input.prompt,
      inputs: input.inputs === null ? null : { ...input.inputs },
      from: input.from,
      choices: {
        model: input.model,
        effort: input.effort,
        permissionMode: input.permissionMode,
        fastMode: input.fastMode,
      },
      startRef: input.startRef,
      taskId: input.taskId,
    },
    server: input.server,
  });
}

export function toSignInServerAgainCommand(
  input: SignInServerAgainInput,
): SignInFlowServerCommand {
  return new SignInFlowServerCommand({
    start: { runId: input.runId, from: input.from, ab: input.ab },
    server: input.server,
  });
}

export function toGetSignInAgainQuery(
  input: SignInServerAgainInput,
): GetFlowSignInQuery {
  return new GetFlowSignInQuery({
    start: { runId: input.runId, from: input.from, ab: input.ab },
    server: input.server,
  });
}

export function toServerSignIn(start: McpSignInStart): ServerSignIn {
  return {
    state: start.state,
    url: start.state === "opened" ? start.url : null,
  };
}

export function toServerSignInSettled(signedIn: boolean): ServerSignInSettled {
  return { signedIn };
}
