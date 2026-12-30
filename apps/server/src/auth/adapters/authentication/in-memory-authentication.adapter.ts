import { createHash, randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

import { SIGN_IN_REFUSED_CODE } from "@repo/server-contract/sign-in";

import type {
  AuthenticationPort,
  AuthenticationSettings,
  OpenSession,
} from "./authentication.port";

const BEARER = /^bearer /iu;

export class InMemoryAuthenticationAdapter implements AuthenticationPort {
  public readonly starts: AuthenticationSettings[] = [];

  readonly #sessions = new Map<string, OpenSession>();

  readonly #started = Promise.withResolvers<null>();

  public start(settings: AuthenticationSettings): Promise<void> {
    this.starts.push(settings);
    this.#started.resolve(null);
    return Promise.resolve();
  }

  public open(session: OpenSession): void {
    this.#sessions.set(session.token, session);
  }

  public async handleSignIn(
    _request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    await this.#started.promise;
    response
      .writeHead(401, { "content-type": "application/json" })
      .end(JSON.stringify({ code: SIGN_IN_REFUSED_CODE }));
  }

  public async findSession(authorization: string): Promise<OpenSession | null> {
    await this.#started.promise;
    if (!BEARER.test(authorization)) {
      return null;
    }
    const token = authorization.replace(BEARER, "").trim();
    return this.#sessions.get(token) ?? null;
  }

  public async endSession(token: string): Promise<void> {
    await this.#started.promise;
    this.#sessions.delete(token);
  }

  public async hashPassword(password: string): Promise<string> {
    await this.#started.promise;
    const salt = randomBytes(16).toString("hex");
    const hash = createHash("sha256").update(`${salt}:${password}`);
    return `${salt}:${hash.digest("hex")}`;
  }

  public async createSessionToken(): Promise<string> {
    await this.#started.promise;
    return randomBytes(16).toString("hex");
  }
}
