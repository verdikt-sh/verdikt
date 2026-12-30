import type { IncomingMessage, ServerResponse } from "node:http";

import type { Role } from "@repo/server-contract/access";

export const AUTHENTICATION_PORT = Symbol("AUTHENTICATION_PORT");

export type AuthenticationLogLevel = "debug" | "info" | "warn" | "error";

export interface AuthenticationSettings {
  secret: string;
  publicUrl: string;
  log: (level: AuthenticationLogLevel, message: string) => void;
}

export interface OpenSession {
  id: string;
  token: string;
  credentialVersion: number;
  member: {
    id: string;
    role: Role;
    credentialVersion: number;
  };
}

export interface AuthenticationPort {
  start(settings: AuthenticationSettings): Promise<void>;
  handleSignIn(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void>;
  findSession(authorization: string): Promise<OpenSession | null>;
  endSession(token: string): Promise<void>;
  hashPassword(password: string): Promise<string>;
  createSessionToken(): Promise<string>;
}
