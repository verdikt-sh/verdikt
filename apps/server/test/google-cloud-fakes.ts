import { once } from "node:events";
import { createServer, type Server } from "node:http";

import { vi } from "vitest";

import type { FakeGcs } from "~/blob-store/test-utils/fake-gcs.container";

const GOOGLE = "https://storage.googleapis.com";

const TOKEN_PATH =
  "/computeMetadata/v1/instance/service-accounts/default/token";

export class FakeGoogleMetadata {
  public constructor(private readonly server: Server) {}

  public host(): string {
    const address = this.server.address();
    if (address === null || typeof address === "string") {
      throw new Error("the fake metadata server listens on no port");
    }
    return `127.0.0.1:${String(address.port)}`;
  }

  public async stop(): Promise<void> {
    this.server.closeAllConnections();
    this.server.close();
    await once(this.server, "close");
  }
}

export async function startFakeGoogleMetadata(
  token: Record<string, unknown>,
): Promise<FakeGoogleMetadata> {
  const server = createServer((request, response) => {
    response.setHeader("metadata-flavor", "Google");
    if (request.url?.startsWith(TOKEN_PATH) === true) {
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify(token));
      return;
    }
    response.end("a-project");
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return new FakeGoogleMetadata(server);
}

export function sendGoogleTo(gcs: FakeGcs): Set<string | null> {
  const authorizations = new Set<string | null>();
  const guarded = globalThis.fetch;
  vi.stubGlobal(
    "fetch",
    (input: string | URL | Request, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : input.toString();
      if (!url.startsWith(`${GOOGLE}/`)) {
        return guarded(input, init);
      }
      authorizations.add(new Headers(init?.headers).get("authorization"));
      return guarded(url.replace(GOOGLE, gcs.endpoint()), init);
    },
  );
  return authorizations;
}
