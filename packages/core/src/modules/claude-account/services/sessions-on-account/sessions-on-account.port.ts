export const SESSIONS_ON_ACCOUNT = Symbol("SESSIONS_ON_ACCOUNT");

export interface SessionsOnAccount {
  turnOffOn(accountId: string): Promise<void>;
}

export const NO_SESSIONS_ON_ACCOUNT: SessionsOnAccount = {
  turnOffOn: () => Promise.resolve(),
};
