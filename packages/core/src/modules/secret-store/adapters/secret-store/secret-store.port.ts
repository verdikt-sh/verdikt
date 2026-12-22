export const SECRET_STORE_PORT = Symbol("SECRET_STORE_PORT");

export type SecretName =
  | "server-session"
  | "server-sessions"
  | "flow:secrets"
  | "flow:run-inputs"
  | "mcp:sign-ins";

export type SecretCipher = {
  encrypt(plain: string): Promise<string | null>;
  decrypt(cipher: string): Promise<string | null>;
};

export interface SecretWrite {
  value: string;
  signal: AbortSignal;
}

export type SecretRead =
  | { state: "kept"; value: string }
  | { state: "absent" }
  | { state: "unreadable" };

export const ABSENT: SecretRead = { state: "absent" };

export const UNREADABLE: SecretRead = { state: "unreadable" };

export interface SecretStorePort {
  read(name: SecretName): Promise<SecretRead>;
  write(name: SecretName, write: SecretWrite): Promise<boolean>;
  forget(name: SecretName): Promise<void>;
  replace(name: SecretName, write: SecretWrite): Promise<boolean>;
  canKeep(): Promise<boolean>;
}
