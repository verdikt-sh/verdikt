import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

import type { Device } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { SERVER_ROLES } from "@repo/core/modules/server/domain/server/server.catalog";
import type { ServerIdentity } from "@repo/core/modules/server/domain/server/server.types";
import {
  DEFAULT_DOCUMENT_SETTINGS,
  documentSettingsOf,
} from "@repo/server-contract/document-path";
import { documentSettingsSchema } from "@repo/server-contract/documents.contract";
import { signInRequestSchema } from "@repo/server-contract/sign-in";
import { z } from "zod";

export const FAKE_ORGANISATION_ID = "0193f5a0-7c1e-7a00-8000-000000000001";

export const fakeServerScriptSchema = z.object({
  answers: z.enum(["ok", "unreachable", "busy"]),
  organisation: z.string(),
  organisationId: z.string().nullable().default(FAKE_ORGANISATION_ID),
  pluginRepository: z.string().nullable().default(null),
  documents: documentSettingsSchema
    .transform(documentSettingsOf)
    .nullable()
    .default({
      keptKinds: [...DEFAULT_DOCUMENT_SETTINGS.keptKinds],
      maxBytes: DEFAULT_DOCUMENT_SETTINGS.maxBytes,
    }),
  release: z.string(),
  protocol: z.number().int(),
  appFloor: z.object({ protocol: z.number().int(), release: z.string() }),
  features: z.array(z.string()).default([]),
  conversationsMaxBytes: z.number().int().min(0).nullable().default(null),
  accounts: z.array(
    z.object({
      email: z.string(),
      password: z.string(),
      role: z.enum(SERVER_ROLES),
    }),
  ),
  devices: z
    .array(
      z.object({
        id: z.string(),
        name: z.string().nullable(),
        appVersion: z.string().nullable(),
        signedInAt: z.string(),
        lastActiveAt: z.string(),
      }),
    )
    .default([]),
  session: z.enum(["valid", "revoked"]).default("valid"),
  links: z
    .array(
      z.object({
        token: z.string(),
        kind: z.enum(["invitation", "first-admin", "reset"]),
        state: z.enum(["valid", "used", "expired"]).default("valid"),
        invitedBy: z.string().nullable().default(null),
        email: z.string().nullable().default(null),
      }),
    )
    .default([]),
  members: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        email: z.string(),
        role: z.enum(SERVER_ROLES),
        deviceCount: z.number().int().min(0),
      }),
    )
    .default([]),
  issues: z
    .object({
      invitation: z.string().default("fake-invitation"),
      reset: z.string().default("fake-reset"),
    })
    .default({ invitation: "fake-invitation", reset: "fake-reset" }),
});

const TOKEN_PREFIX = "fake-session:";

const fakeTokenSchema = z.object({
  email: z.string(),
  device: z.object({
    name: z.string(),
    appVersion: z.string(),
    signedInAt: z.string(),
  }),
});

export type FakeToken = z.infer<typeof fakeTokenSchema>;

export type FakeServerScript = z.infer<typeof fakeServerScriptSchema>;

export type FakeServerScriptInput = z.input<typeof fakeServerScriptSchema>;

export function tokenOf(token: FakeToken): string {
  return `${TOKEN_PREFIX}${Buffer.from(JSON.stringify(token)).toString("base64url")}`;
}

export function signInRefusalOf(
  email: string,
): "credentials" | "email-invalid" {
  return signInRequestSchema.shape.email.safeParse(email).success
    ? "credentials"
    : "email-invalid";
}

export function sessionTokenOf(
  email: string,
  device: { deviceName: string; appVersion: string },
): string {
  return tokenOf({
    email,
    device: {
      name: device.deviceName,
      appVersion: device.appVersion,
      signedInAt: new Date().toISOString(),
    },
  });
}

export function readToken(token: string): FakeToken | null {
  if (!token.startsWith(TOKEN_PREFIX)) {
    return null;
  }
  try {
    const parsed = fakeTokenSchema.safeParse(
      JSON.parse(
        Buffer.from(token.slice(TOKEN_PREFIX.length), "base64url").toString(),
      ),
    );
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function readFakeServerScript(
  scriptFile: string | null,
): Promise<FakeServerScript | null> {
  if (scriptFile === null) {
    return null;
  }
  try {
    const parsed = fakeServerScriptSchema.safeParse(
      JSON.parse(await readFile(scriptFile, "utf8")),
    );
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function memberIdOf(email: string): string {
  const hex = createHash("sha256").update(email).digest("hex");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `8${hex.slice(13, 16)}`,
    `8${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join("-");
}

export function identityOf(
  script: FakeServerScript,
  account: { email: string; role: ServerIdentity["role"] },
): ServerIdentity {
  return {
    organisation: script.organisation,
    organisationId: script.organisationId,
    pluginRepository: script.pluginRepository,
    memberId: memberIdOf(account.email),
    email: account.email,
    role: account.role,
    documents: script.documents,
  };
}

export function currentDeviceOf({ device }: FakeToken): Device {
  return {
    id: "this-device",
    name: device.name,
    appVersion: device.appVersion,
    signedInAt: device.signedInAt,
    lastActiveAt: device.signedInAt,
    current: true,
  };
}
