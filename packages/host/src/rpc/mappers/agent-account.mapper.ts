import { AddAgentAccountCommand } from "@repo/core/modules/agent-account/commands/add-agent-account/add-agent-account.command";
import type { AddAgentAccountResponseDto } from "@repo/core/modules/agent-account/commands/add-agent-account/add-agent-account.response.dto";
import { CancelSignInCommand } from "@repo/core/modules/agent-account/commands/cancel-sign-in/cancel-sign-in.command";
import { ChangeSpaceAccountCommand } from "@repo/core/modules/agent-account/commands/change-space-account/change-space-account.command";
import { ChooseSessionAccountCommand } from "@repo/core/modules/agent-account/commands/choose-session-account/choose-session-account.command";
import { EnterSignInCodeCommand } from "@repo/core/modules/agent-account/commands/enter-sign-in-code/enter-sign-in-code.command";
import { RemoveAgentAccountCommand } from "@repo/core/modules/agent-account/commands/remove-agent-account/remove-agent-account.command";
import { SignInAgentAccountCommand } from "@repo/core/modules/agent-account/commands/sign-in-agent-account/sign-in-agent-account.command";
import { GetAgentAccountOverviewQuery } from "@repo/core/modules/agent-account/queries/get-agent-account-overview/get-agent-account-overview.query";
import type { GetAgentAccountOverviewResponseDto } from "@repo/core/modules/agent-account/queries/get-agent-account-overview/get-agent-account-overview.response.dto";
import { GetSpaceChangeFactsQuery } from "@repo/core/modules/agent-account/queries/get-space-change-facts/get-space-change-facts.query";
import type { GetSpaceChangeFactsResponseDto } from "@repo/core/modules/agent-account/queries/get-space-change-facts/get-space-change-facts.response.dto";
import type {
  AddAgentAccountInput,
  AddedAgentAccount,
  AgentAccountDone,
  AgentAccountInput,
  AgentAccountOverviewInput,
  AgentAccountOverviewSnapshot,
  ChangeSpaceAccountInput,
  ChooseSessionAccountInput,
  EnterAccountCodeInput,
  SpaceChangeFacts,
  SpaceChangeInput,
} from "@repo/sdk/agent-account";

export function toGetAgentAccountOverviewQuery({
  readsSignIns,
}: AgentAccountOverviewInput): GetAgentAccountOverviewQuery {
  return new GetAgentAccountOverviewQuery({ readsSignIns });
}

export function toAgentAccountOverviewSnapshot({
  overview,
  next,
}: GetAgentAccountOverviewResponseDto): AgentAccountOverviewSnapshot {
  return { overview, next };
}

export function toAddedAgentAccount({
  accountId,
}: AddAgentAccountResponseDto): AddedAgentAccount {
  return { accountId };
}

export function toGetSpaceChangeFactsQuery(
  input: SpaceChangeInput,
): GetSpaceChangeFactsQuery {
  return new GetSpaceChangeFactsQuery({
    spaceId: input.spaceId,
    accountId: input.accountId,
  });
}

export function toSpaceChangeFacts({
  running,
  interrupted,
  inFlowRuns,
}: GetSpaceChangeFactsResponseDto): SpaceChangeFacts {
  return { running, interrupted, inFlowRuns };
}

export function toAddAgentAccountCommand(
  input: AddAgentAccountInput,
): AddAgentAccountCommand {
  return new AddAgentAccountCommand({ provider: input.provider });
}

export function toSignInAgentAccountCommand(
  input: AgentAccountInput,
): SignInAgentAccountCommand {
  return new SignInAgentAccountCommand({ accountId: input.accountId });
}

export function toEnterSignInCodeCommand(
  input: EnterAccountCodeInput,
): EnterSignInCodeCommand {
  return new EnterSignInCodeCommand({
    accountId: input.accountId,
    code: input.code,
  });
}

export function toCancelSignInCommand(
  input: AgentAccountInput,
): CancelSignInCommand {
  return new CancelSignInCommand({ accountId: input.accountId });
}

export function toRemoveAgentAccountCommand(
  input: AgentAccountInput,
): RemoveAgentAccountCommand {
  return new RemoveAgentAccountCommand({ accountId: input.accountId });
}

export function toChangeSpaceAccountCommand(
  input: ChangeSpaceAccountInput,
): ChangeSpaceAccountCommand {
  return new ChangeSpaceAccountCommand({
    spaceId: input.spaceId,
    accountId: input.accountId,
    running: input.running,
  });
}

export function toChooseSessionAccountCommand(
  input: ChooseSessionAccountInput,
): ChooseSessionAccountCommand {
  return new ChooseSessionAccountCommand({
    sessionId: input.sessionId,
    accountId: input.accountId,
  });
}

export function toAgentAccountDone(_done: void): AgentAccountDone {
  return null;
}
