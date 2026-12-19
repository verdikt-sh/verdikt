import { randomBytes } from "node:crypto";

import { Inject, Injectable } from "@nestjs/common";
import { versionedJson } from "@repo/core/libs/json/versioned-json";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  MCP_AUTHORIZATION_PORT,
  type McpAuthorizationPort,
  type McpSignIn,
  NO_MCP_SIGN_IN,
} from "@repo/core/modules/mcp-server/adapters/mcp-authorization/mcp-authorization.port";
import {
  MCP_REDIRECT_PORT,
  type McpRedirect,
  type McpRedirectPort,
} from "@repo/core/modules/mcp-server/adapters/mcp-redirect/mcp-redirect.port";
import type { SecretName } from "@repo/core/modules/secret-store/adapters/secret-store/secret-store.port";
import { SecretStoreService } from "@repo/core/modules/secret-store/secret-store.service";
import { z } from "zod";

export const MCP_SIGN_INS: SecretName = "mcp:sign-ins";

const RENEW_BEFORE_MS = 60_000;
const STATE_BYTES = 24;

const RECORD = z.record(z.string(), z.unknown());

const SIGN_INS_JSON = versionedJson(
  z.record(
    z.string(),
    z.object({
      accessToken: z.string().nullable(),
      expiresAt: z.number().nullable(),
      redirectUrl: z.string().nullable(),
      kept: z.object({
        client: RECORD.nullable(),
        tokens: RECORD.nullable(),
        discovery: RECORD.nullable(),
      }),
    }),
  ),
);

type SignIns = Record<string, McpSignIn>;

interface PendingSignIn {
  serverUrl: string;
  redirect: McpRedirect;
  verifier: string;
  signIn: McpSignIn;
}

export type McpSignInStart =
  | { state: "signed-in" }
  | { state: "opened"; url: string }
  | { state: "unavailable" };

function registeredFor(signIn: McpSignIn, redirectUrl: string): McpSignIn {
  return signIn.redirectUrl === redirectUrl
    ? signIn
    : { ...signIn, kept: { ...signIn.kept, client: null } };
}

@Injectable()
export class McpSignInService {
  private writing: Promise<unknown> = Promise.resolve();
  private readonly renewing = new Map<string, Promise<string | null>>();
  private readonly opened = new Map<
    string,
    { url: string; done: Promise<void> }
  >();

  public constructor(
    @Inject(MCP_AUTHORIZATION_PORT)
    private readonly authorization: McpAuthorizationPort,
    @Inject(MCP_REDIRECT_PORT) private readonly redirects: McpRedirectPort,
    private readonly secrets: SecretStoreService,
    private readonly clock: ClockService,
    private readonly logging: LoggingService,
  ) {}

  public async signedIn(serverUrl: string): Promise<boolean> {
    return (await this.bearerOf(serverUrl)) !== null;
  }

  public async settled(serverUrl: string): Promise<boolean> {
    const opened = this.opened.get(serverUrl) ?? null;
    if (opened !== null) {
      await opened.done;
    }
    return this.signedIn(serverUrl);
  }

  public async start(serverUrl: string): Promise<McpSignInStart> {
    const opened = this.opened.get(serverUrl) ?? null;
    if (opened !== null) {
      return { state: "opened", url: opened.url };
    }
    if (!(await this.secrets.canKeep())) {
      return { state: "unavailable" };
    }
    const state = randomBytes(STATE_BYTES).toString("base64url");
    const redirect = await this.redirects.open(state);
    const begun = await this.authorization
      .begin({
        serverUrl,
        redirectUrl: redirect.url,
        state,
        signIn: registeredFor(await this.signInOf(serverUrl), redirect.url),
      })
      .catch((error: unknown) => {
        redirect.close();
        throw error;
      });
    if (begun.kind === "signed-in") {
      redirect.close();
      await this.keep(serverUrl, begun.signIn);
      return { state: "signed-in" };
    }
    const done = this.finish({
      serverUrl,
      redirect,
      verifier: begun.verifier,
      signIn: begun.signIn,
    });
    this.opened.set(serverUrl, { url: begun.url, done });
    return { state: "opened", url: begun.url };
  }

  public async bearerOf(serverUrl: string): Promise<string | null> {
    const signIn = await this.signInOf(serverUrl);
    if (signIn.accessToken === null || !this.expired(signIn)) {
      return signIn.accessToken;
    }
    const renewing = this.renewing.get(serverUrl) ?? null;
    if (renewing !== null) {
      return renewing;
    }
    const renewal = this.renewed(serverUrl, signIn).finally(() => {
      this.renewing.delete(serverUrl);
    });
    this.renewing.set(serverUrl, renewal);
    return renewal;
  }

  private async renewed(
    serverUrl: string,
    signIn: McpSignIn,
  ): Promise<string | null> {
    let renewed: McpSignIn | null;
    try {
      renewed = await this.authorization.renew({ serverUrl, signIn });
    } catch (error: unknown) {
      this.logging.warn("MCP sign-in could not be renewed", {
        context: "mcp-sign-in",
        serverUrl,
        error: error instanceof Error ? error.name : "unknown",
      });
      return null;
    }
    if (renewed === null) {
      return null;
    }
    await this.keep(serverUrl, renewed).catch((error: unknown) => {
      this.logging.warn("renewed MCP sign-in could not be kept", {
        context: "mcp-sign-in",
        serverUrl,
        error: error instanceof Error ? error.name : "unknown",
      });
    });
    return renewed.accessToken;
  }

  private expired({ expiresAt }: McpSignIn): boolean {
    return (
      expiresAt !== null &&
      this.clock.now().getTime() >= expiresAt - RENEW_BEFORE_MS
    );
  }

  private async signInOf(serverUrl: string): Promise<McpSignIn> {
    return (await this.read())?.[serverUrl] ?? NO_MCP_SIGN_IN;
  }

  private async read(): Promise<SignIns | null> {
    const read = await this.secrets.get(MCP_SIGN_INS);
    if (read.state === "absent") {
      return {};
    }
    if (read.state === "unreadable") {
      return null;
    }
    try {
      return SIGN_INS_JSON.parse(read.value);
    } catch {
      return null;
    }
  }

  private async finish(pending: PendingSignIn): Promise<void> {
    const { serverUrl, redirect } = pending;
    try {
      const callback = await redirect.callback;
      if (callback === null) {
        return;
      }
      const finished = await this.authorization.finish({
        serverUrl,
        redirectUrl: redirect.url,
        code: callback.code,
        issuer: callback.issuer,
        verifier: pending.verifier,
        signIn: pending.signIn,
      });
      await this.keep(serverUrl, finished);
    } catch (error: unknown) {
      this.logging.warn("MCP sign-in did not finish", {
        context: "mcp-sign-in",
        serverUrl,
        error: error instanceof Error ? error.name : "unknown",
      });
    } finally {
      this.opened.delete(serverUrl);
    }
  }

  private async keep(serverUrl: string, signIn: McpSignIn): Promise<void> {
    const next = this.writing.then(async () => {
      const kept = await this.read();
      if (kept === null) {
        this.logging.warn("MCP sign-ins on this device could not be read", {
          context: "mcp-sign-in",
          serverUrl,
        });
        return false;
      }
      const signIns = { ...kept, [serverUrl]: signIn };
      return this.secrets.set(MCP_SIGN_INS, SIGN_INS_JSON.stringify(signIns));
    });
    this.writing = next.catch(() => false);
    if (!(await next)) {
      throw new Error("the sign-in could not be kept on this device");
    }
  }
}
