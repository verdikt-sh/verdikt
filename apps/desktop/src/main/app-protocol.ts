import { extname, join } from "node:path";
import { pathToFileURL } from "node:url";

import type { HostTheme } from "@repo/host/host-protocol";
import { DOCUMENT_FRAME_SCHEME } from "@repo/sdk/electron-bridge";
import { net, protocol } from "electron";

import { appPathOf, resolveAppFile } from "./app-file.js";
import { contentSecurityPolicyFor } from "./content-security-policy.js";
import { documentFrameResponse } from "./document-frame.js";
import { withTheme } from "./page-theme.js";
import { APP_HOST, APP_SCHEME } from "./renderer-source.js";

export function registerSchemes(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: APP_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        codeCache: true,
      },
    },
    {
      scheme: DOCUMENT_FRAME_SCHEME,
      privileges: { standard: true, secure: true },
    },
  ]);
}

async function bodyOf(
  response: Response,
  { page, theme }: { page: boolean; theme: HostTheme },
): Promise<string | Response["body"]> {
  return page ? withTheme(await response.text(), theme) : response.body;
}

export function serveAppProtocol(
  getRoot: () => string,
  theme: { current(): HostTheme },
): void {
  protocol.handle(APP_SCHEME, async (request) => {
    const url = new URL(request.url);
    if (url.host !== APP_HOST) {
      return new Response("Not found", { status: 404 });
    }
    const root = getRoot();
    const file = resolveAppFile(root, url.pathname);
    if (!file) {
      return new Response("Forbidden", { status: 403 });
    }
    const index = join(root, "index.html");
    const target = extname(file) ? file : index;
    const response = await net
      .fetch(pathToFileURL(target).toString())
      .catch(() => null);
    if (!response?.ok) {
      return new Response("Not found", { status: 404 });
    }
    const headers = new Headers(response.headers);
    headers.set(
      "content-security-policy",
      contentSecurityPolicyFor(appPathOf(root, target)),
    );
    headers.set("x-content-type-options", "nosniff");
    headers.set("cache-control", "no-cache");
    headers.delete("content-length");
    const body = await bodyOf(response, {
      page: target === index,
      theme: theme.current(),
    });
    return new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  });
}

export function serveDocumentFrame(): void {
  protocol.handle(DOCUMENT_FRAME_SCHEME, (request) => {
    const { status, headers, body } = documentFrameResponse(request.url);
    return new Response(body, { status, headers });
  });
}
