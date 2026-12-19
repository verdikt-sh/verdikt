import { FakeMcpAuthorizationAdapter } from "@repo/core/modules/mcp-server/adapters/mcp-authorization/fake-mcp-authorization.adapter";
import {
  type McpAuthorizationPort,
  type McpSignIn,
  NO_MCP_SIGN_IN,
} from "@repo/core/modules/mcp-server/adapters/mcp-authorization/mcp-authorization.port";
import { SdkMcpAuthorizationAdapter } from "@repo/core/modules/mcp-server/adapters/mcp-authorization/sdk-mcp-authorization.adapter";
import { describe, expect, it } from "vitest";

const NOW = Date.parse("2026-12-19T22:00:00Z");
const SERVER = "https://mcp.tracker.example/mcp";
const ISSUER = "https://mcp.tracker.example";
const REDIRECT = "http://127.0.0.1:4321/callback";

function bodyOf(init: RequestInit | undefined): string {
  const body = init?.body;
  if (typeof body === "string") {
    return body;
  }
  return body instanceof URLSearchParams ? body.toString() : "";
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

async function tokenAnswer(body: string): Promise<Response> {
  const form = new URLSearchParams(body);
  const refresh = form.get("refresh_token");
  if (form.get("grant_type") === "refresh_token" && refresh !== null) {
    return json({
      access_token: `${refresh}-renewed`,
      token_type: "Bearer",
      expires_in: 3600,
      refresh_token: refresh,
    });
  }
  const code = form.get("code") ?? "";
  return json({
    access_token: `token-${code}`,
    token_type: "Bearer",
    expires_in: 3600,
    refresh_token: `refresh-${code}`,
  });
}

const oauthServer: typeof fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input.toString());
  if (url.pathname === "/.well-known/oauth-authorization-server") {
    return json({
      issuer: ISSUER,
      authorization_endpoint: `${ISSUER}/authorize`,
      token_endpoint: `${ISSUER}/token`,
      registration_endpoint: `${ISSUER}/register`,
      response_types_supported: ["code"],
      code_challenge_methods_supported: ["S256"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      token_endpoint_auth_methods_supported: ["none"],
    });
  }
  if (url.pathname === "/register") {
    const metadata: unknown = JSON.parse(bodyOf(init) || "{}");
    return json({ client_id: "client-1", ...Object(metadata) }, 201);
  }
  if (url.pathname === "/token") {
    return tokenAnswer(bodyOf(init));
  }
  return json({ error: "not_found" }, 404);
};

async function signedIn(
  authorization: McpAuthorizationPort,
): Promise<McpSignIn> {
  const begun = await authorization.begin({
    serverUrl: SERVER,
    redirectUrl: REDIRECT,
    state: "state-1",
    signIn: NO_MCP_SIGN_IN,
  });
  if (begun.kind !== "redirect") {
    throw new Error("a first sign-in opens the sign-in page");
  }
  return authorization.finish({
    serverUrl: SERVER,
    redirectUrl: REDIRECT,
    code: "code-1",
    issuer: null,
    verifier: begun.verifier,
    signIn: begun.signIn,
  });
}

describe.each([
  {
    name: "SdkMcpAuthorizationAdapter",
    port: (): McpAuthorizationPort =>
      new SdkMcpAuthorizationAdapter({ now: () => NOW, fetch: oauthServer }),
  },
  {
    name: "FakeMcpAuthorizationAdapter",
    port: (): McpAuthorizationPort =>
      new FakeMcpAuthorizationAdapter(() => NOW),
  },
])("$name", ({ port }) => {
  it("sends a first sign-in to the server's sign-in page with its state", async () => {
    const begun = await port().begin({
      serverUrl: SERVER,
      redirectUrl: REDIRECT,
      state: "state-1",
      signIn: NO_MCP_SIGN_IN,
    });

    expect(begun.kind).toBe("redirect");
    const url = new URL(begun.kind === "redirect" ? begun.url : "https://x");
    expect(url.searchParams.get("state")).toBe("state-1");
    expect(url.searchParams.get("redirect_uri")).toBe(REDIRECT);
  });

  it("gives the token the server exchanges for the code, and when it expires", async () => {
    const signIn = await signedIn(port());

    expect(signIn).toMatchObject({
      accessToken: "token-code-1",
      expiresAt: NOW + 3600 * 1000,
      redirectUrl: REDIRECT,
    });
  });

  it("renews a token with its refresh token, without the sign-in page", async () => {
    const authorization = port();
    const signIn = await signedIn(authorization);

    const renewed = await authorization.renew({ serverUrl: SERVER, signIn });

    expect(renewed?.accessToken).toBe("refresh-code-1-renewed");
  });

  it("gives nothing to renew a token that has no refresh token", async () => {
    const authorization = port();
    const signIn = await signedIn(authorization);
    const { refresh_token: _dropped, ...tokens } = signIn.kept.tokens ?? {};

    const renewed = await authorization.renew({
      serverUrl: SERVER,
      signIn: { ...signIn, kept: { ...signIn.kept, tokens } },
    });

    expect(renewed).toBeNull();
  });

  it("signs in again without the sign-in page while a refresh token works", async () => {
    const authorization = port();
    const signIn = await signedIn(authorization);

    const begun = await authorization.begin({
      serverUrl: SERVER,
      redirectUrl: REDIRECT,
      state: "state-2",
      signIn,
    });

    expect(begun.kind).toBe("signed-in");
  });
});
