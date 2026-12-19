export const MCP_AUTHORIZATION_PORT = Symbol("MCP_AUTHORIZATION_PORT");

export type McpRecord = Record<string, unknown>;

export interface McpSignInKept {
  client: McpRecord | null;
  tokens: McpRecord | null;
  discovery: McpRecord | null;
}

export interface McpSignIn {
  accessToken: string | null;
  expiresAt: number | null;
  redirectUrl: string | null;
  kept: McpSignInKept;
}

export const NO_MCP_SIGN_IN: McpSignIn = {
  accessToken: null,
  expiresAt: null,
  redirectUrl: null,
  kept: { client: null, tokens: null, discovery: null },
};

export interface McpSignInBegin {
  serverUrl: string;
  redirectUrl: string;
  state: string;
  signIn: McpSignIn;
}

export type McpSignInBegun =
  | { kind: "signed-in"; signIn: McpSignIn }
  | { kind: "redirect"; url: string; verifier: string; signIn: McpSignIn };

export interface McpSignInFinish {
  serverUrl: string;
  redirectUrl: string;
  code: string;
  issuer: string | null;
  verifier: string;
  signIn: McpSignIn;
}

export interface McpSignInRenew {
  serverUrl: string;
  signIn: McpSignIn;
}

export interface McpAuthorizationPort {
  begin(request: McpSignInBegin): Promise<McpSignInBegun>;
  finish(request: McpSignInFinish): Promise<McpSignIn>;
  renew(request: McpSignInRenew): Promise<McpSignIn | null>;
}
