export const SECRET_STORE_PORT = Symbol("SECRET_STORE_PORT");

export type SecretName = "server-session" | "server-sessions";

export type SecretCipher = {
  encrypt(plain: string): Promise<string | null>;
  decrypt(cipher: string): Promise<string | null>;
};

export interface SecretWrite {
  value: string;
  signal: AbortSignal;
}

export interface SecretStorePort {
  read(name: SecretName): Promise<string | null>;
  write(name: SecretName, write: SecretWrite): Promise<boolean>;
  forget(name: SecretName): Promise<void>;
  canKeep(): Promise<boolean>;
}
