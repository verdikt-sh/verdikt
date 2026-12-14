import type { IncomingMessage, ServerResponse } from "node:http";

import { Injectable, type NestMiddleware } from "@nestjs/common";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

export const UNTRUSTED_PROXY_WARNING =
  "a request reached the server through a proxy, with an X-Forwarded-For header, while TRUSTED_PROXIES is empty: every member shares one limit of sign-in and link attempts. Set TRUSTED_PROXIES, as docs/self-hosting.md says under Behind a reverse proxy";

@Injectable()
export class UntrustedProxyMiddleware implements NestMiddleware {
  #warned = false;

  public constructor(
    private readonly config: CoreConfigService,
    private readonly logger: LoggingService,
  ) {}

  public use(
    request: IncomingMessage,
    _response: ServerResponse,
    next: () => void,
  ): void {
    const forwardedFor = request.headers["x-forwarded-for"] ?? null;
    if (
      !this.#warned &&
      forwardedFor !== null &&
      this.config.getTrustedProxies() === false
    ) {
      this.#warned = true;
      this.logger.warn(UNTRUSTED_PROXY_WARNING, {
        forwardedAddresses: String(forwardedFor).split(",").length,
      });
    }
    next();
  }
}
