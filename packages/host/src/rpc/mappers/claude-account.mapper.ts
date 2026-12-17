import { AddClaudeAccountCommand } from "@repo/core/modules/claude-account/commands/add-claude-account/add-claude-account.command";
import type { AddClaudeAccountResponseDto } from "@repo/core/modules/claude-account/commands/add-claude-account/add-claude-account.response.dto";
import { CancelSignInCommand } from "@repo/core/modules/claude-account/commands/cancel-sign-in/cancel-sign-in.command";
import { EnterSignInCodeCommand } from "@repo/core/modules/claude-account/commands/enter-sign-in-code/enter-sign-in-code.command";
import { RemoveClaudeAccountCommand } from "@repo/core/modules/claude-account/commands/remove-claude-account/remove-claude-account.command";
import { RenameClaudeAccountCommand } from "@repo/core/modules/claude-account/commands/rename-claude-account/rename-claude-account.command";
import { SignInClaudeAccountAgainCommand } from "@repo/core/modules/claude-account/commands/sign-in-claude-account-again/sign-in-claude-account-again.command";
import { ListClaudeAccountsQuery } from "@repo/core/modules/claude-account/queries/list-claude-accounts/list-claude-accounts.query";
import type { ListClaudeAccountsResponseDto } from "@repo/core/modules/claude-account/queries/list-claude-accounts/list-claude-accounts.response.dto";
import type {
  AddClaudeAccountInput,
  ClaudeAccount,
  ClaudeAccountDone,
  ClaudeAccountInput,
  ClaudeAccountList,
  EnterSignInCodeInput,
  RenameClaudeAccountInput,
} from "@repo/sdk/claude-account";

export function toListClaudeAccountsQuery(): ListClaudeAccountsQuery {
  return new ListClaudeAccountsQuery();
}

export function toAddClaudeAccountCommand(
  input: AddClaudeAccountInput,
): AddClaudeAccountCommand {
  return new AddClaudeAccountCommand({ name: input.name });
}

export function toRenameClaudeAccountCommand(
  input: RenameClaudeAccountInput,
): RenameClaudeAccountCommand {
  return new RenameClaudeAccountCommand({
    accountId: input.accountId,
    name: input.name,
  });
}

export function toSignInClaudeAccountAgainCommand(
  input: ClaudeAccountInput,
): SignInClaudeAccountAgainCommand {
  return new SignInClaudeAccountAgainCommand({ accountId: input.accountId });
}

export function toEnterSignInCodeCommand(
  input: EnterSignInCodeInput,
): EnterSignInCodeCommand {
  return new EnterSignInCodeCommand({
    accountId: input.accountId,
    code: input.code,
  });
}

export function toCancelSignInCommand(
  input: ClaudeAccountInput,
): CancelSignInCommand {
  return new CancelSignInCommand({ accountId: input.accountId });
}

export function toRemoveClaudeAccountCommand(
  input: ClaudeAccountInput,
): RemoveClaudeAccountCommand {
  return new RemoveClaudeAccountCommand({ accountId: input.accountId });
}

export function toClaudeAccountDone(_done: void): ClaudeAccountDone {
  return null;
}

export function toClaudeAccount(
  account: AddClaudeAccountResponseDto,
): ClaudeAccount {
  return {
    id: account.id,
    kind: account.kind,
    name: account.name,
    state: account.state,
    email: account.email,
    plan: account.plan,
  };
}

export function toClaudeAccountList(
  list: ListClaudeAccountsResponseDto,
): ClaudeAccountList {
  return { accounts: list.accounts.map(toClaudeAccount) };
}
