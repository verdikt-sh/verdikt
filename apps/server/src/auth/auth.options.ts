import { randomUUIDv7 } from "node:crypto";

import { PASSWORD_LENGTH } from "@repo/server-contract/links.contract";
import {
  SIGN_IN_PATH,
  SIGN_IN_REFUSED_CODE,
} from "@repo/server-contract/sign-in";
import type { BetterAuthOptions } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { admin, bearer } from "better-auth/plugins";
import { z } from "zod";

import {
  AUTH_BASE_PATH,
  CLIENT_IP_HEADER,
  SESSION_LIFETIME_SECONDS,
} from "~/auth/auth.constants";
import { accessControl, authRoles } from "~/auth/auth.roles";
import type { AuthDatabaseOptions } from "~/auth/database/auth-database.port";
import { SessionStamp } from "~/auth/session-stamp";

export type AuthLogLevel = "debug" | "info" | "warn" | "error";

export interface AuthSettings {
  database: AuthDatabaseOptions;
  secret: string;
  publicUrl: string;
  log: (level: AuthLogLevel, message: string) => void;
}

const TIMESTAMPS = { createdAt: "created_at", updatedAt: "updated_at" };

const SIGN_IN_ENDPOINT = SIGN_IN_PATH.slice(AUTH_BASE_PATH.length);

const signInBodySchema = z.object({ email: z.string() });

function refusedSignIn(): APIError {
  return APIError.from("UNAUTHORIZED", {
    code: SIGN_IN_REFUSED_CODE,
    message: "Invalid email or password",
  });
}

export class AuthOptions {
  public constructor(private readonly settings: AuthSettings) {}

  public build(): BetterAuthOptions {
    const { database, secret, publicUrl, log } = this.settings;
    const stamp = new SessionStamp();
    return {
      appName: "Verdikt",
      baseURL: publicUrl,
      basePath: AUTH_BASE_PATH,
      trustedOrigins: [publicUrl],
      secret,
      ...database,
      telemetry: { enabled: false },
      rateLimit: { enabled: true },
      logger: { level: "warn", log },
      emailAndPassword: {
        enabled: true,
        disableSignUp: true,
        minPasswordLength: PASSWORD_LENGTH.min,
        maxPasswordLength: PASSWORD_LENGTH.max,
        revokeSessionsOnPasswordReset: true,
      },
      user: {
        modelName: "auth_user",
        fields: { emailVerified: "email_verified", ...TIMESTAMPS },
        additionalFields: {
          credentialVersion: {
            type: "number",
            required: true,
            defaultValue: 0,
            input: false,
            fieldName: "credential_version",
          },
        },
      },
      session: {
        modelName: "auth_session",
        expiresIn: SESSION_LIFETIME_SECONDS,
        fields: {
          expiresAt: "expires_at",
          ipAddress: "ip_address",
          userAgent: "user_agent",
          userId: "user_id",
          ...TIMESTAMPS,
        },
        additionalFields: {
          deviceName: {
            type: "string",
            required: false,
            input: false,
            fieldName: "device_name",
          },
          appVersion: {
            type: "string",
            required: false,
            input: false,
            fieldName: "app_version",
          },
          credentialVersion: {
            type: "number",
            required: true,
            defaultValue: 0,
            input: false,
            fieldName: "credential_version",
          },
        },
      },
      account: {
        modelName: "auth_account",
        fields: {
          accountId: "account_id",
          providerId: "provider_id",
          userId: "user_id",
          accessToken: "access_token",
          refreshToken: "refresh_token",
          idToken: "id_token",
          accessTokenExpiresAt: "access_token_expires_at",
          refreshTokenExpiresAt: "refresh_token_expires_at",
          ...TIMESTAMPS,
        },
      },
      verification: {
        modelName: "auth_verification",
        fields: { expiresAt: "expires_at", ...TIMESTAMPS },
      },
      advanced: {
        database: { generateId: () => randomUUIDv7() },
        ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
        disableOriginCheck: false,
        disableCSRFCheck: true,
      },
      hooks: {
        before: createAuthMiddleware(async (context) => {
          if (context.path !== SIGN_IN_ENDPOINT) {
            return { context: {} };
          }
          const body = signInBodySchema.safeParse(context.body);
          const found = body.success
            ? await context.context.internalAdapter.findUserByEmail(
                body.data.email,
              )
            : null;
          return {
            context: { headers: stamp.captured(found?.user ?? null) },
          };
        }),
      },
      databaseHooks: {
        session: {
          create: {
            before: async (session, context) => {
              if (context === null) {
                throw new Error("a session is opened outside a sign-in");
              }
              const stamped = stamp.of(context.headers ?? null);
              if (stamped === null) {
                throw refusedSignIn();
              }
              return { data: { ...session, ...stamped } };
            },
          },
        },
      },
      plugins: [
        admin({
          ac: accessControl,
          roles: authRoles,
          defaultRole: "member",
          adminRoles: ["owner", "admin"],
          schema: {
            user: {
              fields: { banReason: "ban_reason", banExpires: "ban_expires" },
            },
            session: { fields: { impersonatedBy: "impersonated_by" } },
          },
        }),
        bearer(),
      ],
    };
  }
}
