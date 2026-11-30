export const ACCOUNT_NAME_PORT = Symbol("ACCOUNT_NAME_PORT");

export interface AccountNamePort {
  read(): Promise<string | null>;
}
