import type {
  AccountConversations,
  AccountProviderPort,
  ProviderAccount,
  SignInListener,
  SignInRead,
  SignInRun,
} from "@repo/core/modules/agent-account/adapters/account-provider/account-provider.port";
import type { ClaudeAccountService } from "@repo/core/modules/claude-account/claude-account.service";

export class ClaudeAccountProviderAdapter implements AccountProviderPort {
  public constructor(private readonly claude: ClaudeAccountService) {}

  public async read(account: ProviderAccount): Promise<SignInRead> {
    const status = await this.claude.statusOf(account);
    return status.kind === "unreadable"
      ? status
      : {
          kind: "read",
          signedIn: status.loggedIn,
          email: status.email,
          plan: status.plan,
        };
  }

  public signIn(
    account: ProviderAccount,
    listener: SignInListener,
  ): Promise<SignInRun> {
    return this.claude.signIn(account, listener);
  }

  public signOut(account: ProviderAccount): Promise<boolean> {
    return this.claude.signOut(account);
  }

  public async remove(account: ProviderAccount): Promise<void> {
    if (!account.own) {
      await this.claude.remove(account.id);
    }
  }

  public environmentOf(
    account: ProviderAccount,
  ): Promise<Record<string, string> | null> {
    return this.claude.environmentOf(account);
  }

  public conversationsOf(
    account: ProviderAccount,
  ): Promise<AccountConversations> {
    return this.claude.conversationsOf(account);
  }

  public everyConversations(): Promise<AccountConversations[]> {
    return this.claude.everyConversations();
  }
}
