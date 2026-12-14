import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import express from "express";
import { afterEach, describe, expect, it } from "vitest";

import {
  UNTRUSTED_PROXY_WARNING,
  UntrustedProxyMiddleware,
} from "~/http-logging/untrusted-proxy.middleware";

describe("UntrustedProxyMiddleware", () => {
  let server: Server | null = null;

  async function serve(trustedProxies: string): Promise<{
    logger: FakeLoggerAdapter;
    origin: string;
  }> {
    const logger = new FakeLoggerAdapter();
    const middleware = new UntrustedProxyMiddleware(
      new CoreConfigService({ TRUSTED_PROXIES: trustedProxies }),
      new LoggingService(logger),
    );
    const app = express();
    app.use(middleware.use.bind(middleware));
    app.use((_request, response) => {
      response.status(204).end();
    });
    const started = createServer(app);
    server = started;
    await new Promise<void>((resolve) =>
      started.listen(0, "127.0.0.1", resolve),
    );
    const { port } = started.address() as AddressInfo;
    return { logger, origin: `http://127.0.0.1:${String(port)}` };
  }

  afterEach(async () => {
    const started = server;
    if (started !== null) {
      started.closeAllConnections();
      await new Promise((resolve) => started.close(resolve));
    }
  });

  it("warns once, with the number of forwarded addresses, when requests come through a proxy it does not trust", async () => {
    const { logger, origin } = await serve("");
    const forwarded = { "X-Forwarded-For": "203.0.113.7, 198.51.100.2" };

    const first = await fetch(`${origin}/health`, { headers: forwarded });
    await fetch(`${origin}/health`, { headers: forwarded });

    expect(first.status).toBe(204);
    expect(logger.entries).toEqual([
      {
        level: "warn",
        message: UNTRUSTED_PROXY_WARNING,
        fields: { forwardedAddresses: 2 },
      },
    ]);
  });

  it("says nothing of a request that comes straight to the server", async () => {
    const { logger, origin } = await serve("");

    await fetch(`${origin}/health`);

    expect(logger.entries).toEqual([]);
  });

  it("says nothing once TRUSTED_PROXIES is set", async () => {
    const { logger, origin } = await serve("2");

    await fetch(`${origin}/health`, {
      headers: { "X-Forwarded-For": "203.0.113.7, 198.51.100.2" },
    });

    expect(logger.entries).toEqual([]);
  });
});
