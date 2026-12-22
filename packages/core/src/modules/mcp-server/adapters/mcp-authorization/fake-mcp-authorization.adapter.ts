import type {
  McpAuthorizationPort,
  McpSignIn,
  McpSignInBegin,
  McpSignInBegun,
  McpSignInFinish,
  McpSignInRenew,
} from "@repo/core/modules/mcp-server/adapters/mcp-authorization/mcp-authorization.port";

export const FAKE_AUTHORIZE_URL = "https://sign-in.example/authorize";
export const FAKE_VERIFIER = "fake-verifier";
const LIFETIME_MS = 3600 * 1000;

export class FakeMcpAuthorizationAdapter implements McpAuthorizationPort {
  public constructor(private readonly now: () => number = Date.now) {}

  public async begin(request: McpSignInBegin): Promise<McpSignInBegun> {
    const renewed = await this.renew({
      serverUrl: request.serverUrl,
      signIn: { ...request.signIn, redirectUrl: request.redirectUrl },
    });
    if (renewed !== null) {
      return { kind: "signed-in", signIn: renewed };
    }
    const url = new URL(FAKE_AUTHORIZE_URL);
    url.searchParams.set("state", request.state);
    url.searchParams.set("redirect_uri", request.redirectUrl);
    return {
      kind: "redirect",
      url: url.toString(),
      verifier: FAKE_VERIFIER,
      signIn: request.signIn,
    };
  }

  public async finish(request: McpSignInFinish): Promise<McpSignIn> {
    return this.signedIn({
      access: `token-${request.code}`,
      refresh: `refresh-${request.code}`,
      redirectUrl: request.redirectUrl,
    });
  }

  public async renew(request: McpSignInRenew): Promise<McpSignIn | null> {
    const refresh = request.signIn.kept.tokens?.refresh_token;
    const { redirectUrl } = request.signIn;
    if (typeof refresh !== "string" || redirectUrl === null) {
      return null;
    }
    return this.signedIn({
      access: `${refresh}-renewed`,
      refresh,
      redirectUrl,
    });
  }

  private signedIn(tokens: {
    access: string;
    refresh: string;
    redirectUrl: string;
  }): McpSignIn {
    return {
      accessToken: tokens.access,
      expiresAt: this.now() + LIFETIME_MS,
      redirectUrl: tokens.redirectUrl,
      kept: {
        client: { client_id: "fake-client" },
        tokens: {
          access_token: tokens.access,
          refresh_token: tokens.refresh,
          expires_in: LIFETIME_MS / 1000,
        },
        discovery: null,
      },
    };
  }
}
