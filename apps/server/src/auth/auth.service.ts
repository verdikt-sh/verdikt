import { randomBytes, randomUUIDv7 } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

import { Inject, Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

import type { Viewer, ViewerResolver } from "~/access/viewer";
import {
  AUTHENTICATION_PORT,
  type AuthenticationLogLevel,
  type AuthenticationPort,
} from "~/auth/adapters/authentication/authentication.port";
import {
  AUTH_SECRET_REPOSITORY,
  type AuthSecretRepositoryPort,
} from "~/auth/database/auth-secret.repository.port";
import type { PasswordCredential } from "~/auth/password-credential";
import { RolePermissions } from "~/auth/role-permissions";
import { SessionDevices } from "~/auth/session-device";
import { SessionGrant } from "~/auth/session-grant";

const SECRET_BYTES = 32;

export interface SessionRequest {
  at: Date;
  device: { deviceName: string; appVersion: string };
}

export interface CredentialRequest {
  password: string;
  at: Date;
}

@Injectable()
export class AuthService implements ViewerResolver {
  readonly #permissions = new RolePermissions();

  readonly #devices = new SessionDevices();

  public constructor(
    @Inject(AUTHENTICATION_PORT)
    private readonly authentication: AuthenticationPort,
    @Inject(AUTH_SECRET_REPOSITORY)
    private readonly secrets: AuthSecretRepositoryPort,
    private readonly config: CoreConfigService,
    private readonly clock: ClockService,
    private readonly logger: LoggingService,
  ) {}

  public async start(): Promise<void> {
    const secret = await this.secrets.ensure({
      value: randomBytes(SECRET_BYTES).toString("base64url"),
      at: this.clock.now(),
    });
    await this.authentication.start({
      secret,
      publicUrl: this.config.getPublicUrl(),
      log: (level, message) => this.log(level, message),
    });
  }

  public async handleSignIn(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    await this.authentication.handleSignIn(request, response);
  }

  public async resolveViewer(headers: Headers): Promise<Viewer | null> {
    const authorization = headers.get("authorization");
    if (authorization === null) {
      return null;
    }
    const session = await this.authentication.findSession(authorization);
    if (session === null) {
      return null;
    }
    const { member } = session;
    if (session.credentialVersion !== member.credentialVersion) {
      await this.authentication.endSession(session.token);
      return null;
    }
    return {
      memberId: member.id,
      role: member.role,
      sessionId: session.id,
      permissions: this.#permissions.of(member.role),
    };
  }

  public async passwordCredential({
    password,
    at,
  }: CredentialRequest): Promise<PasswordCredential> {
    return {
      id: randomUUIDv7(),
      passwordHash: await this.authentication.hashPassword(password),
      at,
    };
  }

  public async grantSession({
    at,
    device,
  }: SessionRequest): Promise<SessionGrant> {
    return new SessionGrant({
      id: randomUUIDv7(),
      token: await this.authentication.createSessionToken(),
      at,
      device: this.#devices.fromInput(device),
    });
  }

  private log(level: AuthenticationLogLevel, message: string): void {
    this.logger[level](`auth: ${message}`);
  }
}
