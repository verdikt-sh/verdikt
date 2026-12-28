export const ACCOUNT_PROVIDER_PORT = Symbol("ACCOUNT_PROVIDER_PORT");

export interface ProviderAccount {
  id: string;
  own: boolean;
}

export type SignInRead =
  | {
      kind: "read";
      signedIn: boolean;
      email: string | null;
      plan: string | null;
    }
  | { kind: "unreadable" };

export interface SignInLink {
  url: string;
  manualUrl: string | null;
}

export interface SignInListener {
  onLink(link: SignInLink): void;
}

export interface SignInEnd {
  exitCode: number | null;
  timedOut: boolean;
}

export interface SignInRun {
  write(code: string): void;
  cancel(): Promise<void>;
  ended: Promise<SignInEnd>;
}

export interface AccountConversations {
  folder: string;
  seenAs: string;
}

export interface AccountProviderPort {
  read(account: ProviderAccount): Promise<SignInRead>;
  signIn(
    account: ProviderAccount,
    listener: SignInListener,
  ): Promise<SignInRun>;
  signOut(account: ProviderAccount): Promise<boolean>;
  remove(account: ProviderAccount): Promise<void>;
  environmentOf(
    account: ProviderAccount,
  ): Promise<Record<string, string> | null>;
  conversationsOf(account: ProviderAccount): Promise<AccountConversations>;
  everyConversations(): Promise<AccountConversations[]>;
}
