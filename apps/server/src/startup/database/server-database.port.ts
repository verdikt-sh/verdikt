export const SERVER_DATABASE = Symbol("SERVER_DATABASE");

export interface ServerDatabasePort {
  reach(): Promise<void>;
  warning(): Promise<string | null>;
}
