import type { BetterAuthOptions } from "better-auth";

export const AUTH_DATABASE = Symbol("AUTH_DATABASE");

export type AuthDatabaseOptions = Pick<BetterAuthOptions, "database">;

export interface AuthDatabasePort {
  options(): AuthDatabaseOptions;
}
