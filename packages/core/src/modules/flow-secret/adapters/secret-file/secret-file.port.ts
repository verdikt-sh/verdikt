export const SECRET_FILE_PORT = Symbol("SECRET_FILE_PORT");

export interface SecretFilePort {
  location(): string;
  read(): Promise<string | null>;
  write(text: string): Promise<void>;
  replace(text: string): Promise<void>;
}
