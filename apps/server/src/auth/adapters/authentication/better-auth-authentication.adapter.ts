import type { IncomingMessage, ServerResponse } from "node:http";

import { Inject, Injectable } from "@nestjs/common";
import { ROLES } from "@repo/server-contract/access";
import type { Auth } from "better-auth";
import { z } from "zod";

import { SESSION_TOKEN_LENGTH } from "~/auth/auth.constants";
import {
  AUTH_DATABASE,
  type AuthDatabasePort,
} from "~/auth/database/auth-database.port";

import type {
  AuthenticationPort,
  AuthenticationSettings,
  OpenSession,
} from "./authentication.port";

const resolvedSessionSchema = z.object({
  session: z.object({
    id: z.string(),
    token: z.string(),
    credentialVersion: z.number(),
  }),
  user: z.object({
    id: z.string(),
    role: z.enum(ROLES),
    credentialVersion: z.number(),
  }),
});

interface StartedAuth {
  auth: Auth;
  handle: (request: IncomingMessage, response: ServerResponse) => Promise<void>;
  hashPassword: (password: string) => Promise<string>;
  sessionToken: () => string;
}

@Injectable()
export class BetterAuthAuthenticationAdapter implements AuthenticationPort {
  readonly #started = Promise.withResolvers<StartedAuth>();

  public constructor(
    @Inject(AUTH_DATABASE) private readonly database: AuthDatabasePort,
  ) {}

  public async start(settings: AuthenticationSettings): Promise<void> {
    const [
      { betterAuth },
      { toNodeHandler },
      { hashPassword, generateRandomString },
      { AuthOptions },
      { CookielessHandler },
    ] = await Promise.all([
      import("better-auth"),
      import("better-auth/node"),
      import("better-auth/crypto"),
      import("./auth.options"),
      import("./cookieless-handler"),
    ]);
    const options = new AuthOptions({
      ...settings,
      database: this.database.options(),
    });
    const auth = betterAuth(options.build());
    const context = await auth.$context;
    await context.checkSchema?.();
    const cookieless = new CookielessHandler((request) =>
      auth.handler(request),
    );
    this.#started.resolve({
      auth,
      handle: toNodeHandler((request) => cookieless.handle(request)),
      hashPassword,
      sessionToken: () =>
        generateRandomString(SESSION_TOKEN_LENGTH, "a-z", "A-Z", "0-9"),
    });
  }

  public async handleSignIn(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    const { handle } = await this.#started.promise;
    await handle(request, response);
  }

  public async findSession(authorization: string): Promise<OpenSession | null> {
    const { auth } = await this.#started.promise;
    const found: unknown = await auth.api.getSession({
      headers: new Headers({ authorization }),
    });
    if (found === null) {
      return null;
    }
    const parsed = resolvedSessionSchema.safeParse(found);
    if (!parsed.success) {
      throw new Error(
        `a session could not be read (${parsed.error.issues.map((issue) => issue.path.join(".")).join(", ")})`,
      );
    }
    const { session, user } = parsed.data;
    return { ...session, member: user };
  }

  public async endSession(token: string): Promise<void> {
    const { auth } = await this.#started.promise;
    const context = await auth.$context;
    await context.internalAdapter.deleteSession(token);
  }

  public async hashPassword(password: string): Promise<string> {
    const { hashPassword } = await this.#started.promise;
    return hashPassword(password);
  }

  public async createSessionToken(): Promise<string> {
    const { sessionToken } = await this.#started.promise;
    return sessionToken();
  }
}
