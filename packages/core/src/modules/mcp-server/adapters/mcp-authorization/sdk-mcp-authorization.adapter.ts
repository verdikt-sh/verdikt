import { auth, type OAuthClientProvider } from "@modelcontextprotocol/client";
import type {
  McpAuthorizationPort,
  McpSignIn,
  McpSignInBegin,
  McpSignInBegun,
  McpSignInFinish,
  McpSignInKept,
  McpSignInRenew,
} from "@repo/core/modules/mcp-server/adapters/mcp-authorization/mcp-authorization.port";
import { z } from "zod";

const CLIENT_NAME = "Verdikt";

const STORED_CLIENT = z.looseObject({
  client_id: z.string(),
  client_secret: z.string().optional(),
  client_id_issued_at: z.number().optional(),
  client_secret_expires_at: z.number().optional(),
  issuer: z.string().optional(),
});

const STORED_TOKENS = z.looseObject({
  access_token: z.string(),
  token_type: z.string(),
  id_token: z.string().optional(),
  expires_in: z.number().optional(),
  scope: z.string().optional(),
  refresh_token: z.string().optional(),
  issuer: z.string().optional(),
});

const STORED_DISCOVERY = z.looseObject({
  authorizationServerUrl: z.string(),
});

interface Exchange {
  serverUrl: string;
  redirectUrl: string;
  state: string;
  verifier: string | null;
  signIn: McpSignIn;
}

type Provider = OAuthClientProvider & {
  redirected: () => string | null;
  verifierKept: () => string | null;
  signIn: () => McpSignIn;
};

function signInOf({
  kept,
  redirectUrl,
  now,
}: {
  kept: McpSignInKept;
  redirectUrl: string;
  now: number;
}): McpSignIn {
  const tokens = STORED_TOKENS.safeParse(kept.tokens).data ?? null;
  const lifetime = tokens?.expires_in ?? null;
  return {
    accessToken: tokens?.access_token ?? null,
    expiresAt: lifetime === null ? null : now + lifetime * 1000,
    redirectUrl,
    kept,
  };
}

function providerFor(exchange: Exchange, now: () => number): Provider {
  let signIn = exchange.signIn;
  let verifier = exchange.verifier;
  let redirected: string | null = null;
  const keep = (kept: Partial<McpSignInKept>): void => {
    signIn = {
      ...signIn,
      kept: { ...signIn.kept, ...kept },
      redirectUrl: exchange.redirectUrl,
    };
  };
  return {
    get redirectUrl() {
      return exchange.redirectUrl;
    },
    get clientMetadata() {
      return {
        client_name: CLIENT_NAME,
        redirect_uris: [exchange.redirectUrl],
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      };
    },
    state: () => exchange.state,
    clientInformation: () => STORED_CLIENT.safeParse(signIn.kept.client).data,
    saveClientInformation: (information) =>
      keep({ client: { ...information } }),
    tokens: () => STORED_TOKENS.safeParse(signIn.kept.tokens).data,
    saveTokens: (tokens) => {
      keep({ tokens: { ...tokens } });
      signIn = signInOf({
        kept: signIn.kept,
        redirectUrl: exchange.redirectUrl,
        now: now(),
      });
    },
    discoveryState: () =>
      STORED_DISCOVERY.safeParse(signIn.kept.discovery).data,
    saveDiscoveryState: (state) => keep({ discovery: { ...state } }),
    redirectToAuthorization: (url) => {
      redirected = url.toString();
    },
    saveCodeVerifier: (kept) => {
      verifier = kept;
    },
    codeVerifier: () => verifier ?? "",
    invalidateCredentials: (scope) => {
      const all = scope === "all";
      keep({
        client: all || scope === "client" ? null : signIn.kept.client,
        tokens: all || scope === "tokens" ? null : signIn.kept.tokens,
        discovery: all || scope === "discovery" ? null : signIn.kept.discovery,
      });
      if (all || scope === "tokens") {
        signIn = { ...signIn, accessToken: null, expiresAt: null };
      }
    },
    redirected: () => redirected,
    verifierKept: () => verifier,
    signIn: () => signIn,
  };
}

export class SdkMcpAuthorizationAdapter implements McpAuthorizationPort {
  public constructor(
    private readonly options: {
      now: () => number;
      fetch: typeof fetch;
    } = { now: Date.now, fetch: globalThis.fetch },
  ) {}

  public async begin(request: McpSignInBegin): Promise<McpSignInBegun> {
    const provider = providerFor(
      { ...request, verifier: null },
      this.options.now,
    );
    const result = await auth(provider, {
      serverUrl: request.serverUrl,
      fetchFn: this.options.fetch,
    });
    const redirected = provider.redirected();
    if (result === "AUTHORIZED" || redirected === null) {
      return { kind: "signed-in", signIn: provider.signIn() };
    }
    return {
      kind: "redirect",
      url: redirected,
      verifier: provider.verifierKept() ?? "",
      signIn: provider.signIn(),
    };
  }

  public async finish(request: McpSignInFinish): Promise<McpSignIn> {
    const provider = providerFor({ ...request, state: "" }, this.options.now);
    await auth(provider, {
      serverUrl: request.serverUrl,
      authorizationCode: request.code,
      ...(request.issuer === null ? {} : { iss: request.issuer }),
      fetchFn: this.options.fetch,
    });
    return provider.signIn();
  }

  public async renew(request: McpSignInRenew): Promise<McpSignIn | null> {
    const { redirectUrl } = request.signIn;
    if (redirectUrl === null) {
      return null;
    }
    const provider = providerFor(
      { ...request, redirectUrl, state: "", verifier: null },
      this.options.now,
    );
    const result = await auth(provider, {
      serverUrl: request.serverUrl,
      fetchFn: this.options.fetch,
    });
    return result === "AUTHORIZED" ? provider.signIn() : null;
  }
}
