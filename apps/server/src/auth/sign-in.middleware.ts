import { Injectable, type NestMiddleware } from "@nestjs/common";
import { ORPCError } from "@orpc/server";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { DatabaseService } from "@repo/core/modules/database/database.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { SIGN_IN_PATH } from "@repo/server-contract/sign-in";
import type { NextFunction, Request, Response } from "express";

import { ClientAddress } from "~/access/client-address";
import { RetryLater } from "~/access/retry-later";
import {
  CLIENT_IP_HEADER,
  SIGN_IN_BODY_LIMIT_BYTES,
} from "~/auth/auth.constants";
import { AuthService } from "~/auth/auth.service";
import { SignInOrigin } from "~/auth/sign-in-origin";

@Injectable()
export class SignInMiddleware implements NestMiddleware {
  #origin: SignInOrigin | null = null;

  public constructor(
    private readonly auth: AuthService,
    private readonly config: CoreConfigService,
    private readonly database: DatabaseService,
    private readonly logger: LoggingService,
  ) {}

  public use(request: Request, response: Response, next: NextFunction): void {
    if (request.method !== "POST" || request.path !== SIGN_IN_PATH) {
      next();
      return;
    }
    const unread = this.bodyRefusalOf(request);
    if (unread !== null) {
      response
        .status(unread.status)
        .setHeader("connection", "close")
        .json(unread.toJSON());
      return;
    }
    const refused = this.origin().refusalOf(request.headers);
    if (refused !== null) {
      response.status(refused.status).json(refused.toJSON());
      return;
    }
    if (!this.database.isMigrated()) {
      const refusal = RetryLater.migrating();
      response
        .status(refusal.status)
        .setHeader("Retry-After", RetryLater.headerOf(refusal))
        .json(refusal.toJSON());
      return;
    }
    request.headers[CLIENT_IP_HEADER] = ClientAddress.of(request);
    void this.serve(request, response, next);
  }

  private bodyRefusalOf(request: Request): ORPCError<string, unknown> | null {
    if (request.headers["transfer-encoding"] !== undefined) {
      return new ORPCError("LENGTH_REQUIRED", { status: 411 });
    }
    if (Number(request.headers["content-length"]) > SIGN_IN_BODY_LIMIT_BYTES) {
      return new ORPCError("PAYLOAD_TOO_LARGE");
    }
    return null;
  }

  private origin(): SignInOrigin {
    this.#origin ??= new SignInOrigin(this.config.getPublicUrl());
    return this.#origin;
  }

  private async serve(
    request: Request,
    response: Response,
    next: NextFunction,
  ): Promise<void> {
    try {
      await this.auth.handleSignIn(request, response);
    } catch (error) {
      this.logger.error("sign-in failed", { err: error });
      next(error);
    }
  }
}
