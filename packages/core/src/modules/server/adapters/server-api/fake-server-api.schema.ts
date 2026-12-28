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
import { insightsLoadSchema } from "@repo/server-contract/insights.contract";
import {
  serverUpdateRunSchema,
  serverUpdateSchema,
} from "@repo/server-contract/server-update.contract";
import { signInRequestSchema } from "@repo/server-contract/sign-in";
import { z } from "zod";

export const FAKE_ORGANISATION_ID = "0193f5a0-7c1e-7a00-8000-000000000001";

const frictionSchema = z.object({
  id: z.string(),
  sentence: z.string(),
  taskTitle: z.string().nullable().default(null),
  repo: z.string(),
  memberId: z.string(),
  memberName: z.string().nullable(),
  at: z.string(),
});

const usedSkillSchema = z.object({
  skill: z.string(),
  level: z.enum(["org", "repo"]),
  uses: z.number(),
});

const diskSchema = z.object({ total: z.number(), free: z.number() });

const storageSchema = z.object({
  total: z.number(),
  disk: diskSchema.nullable(),
  perMonth: z.number().nullable(),
  curve: z.array(z.object({ day: z.string(), bytes: z.number() })),
  kinds: z.array(
    z.object({
      kind: z.string(),
      bytes: z.number(),
      count: z.number(),
      percent: z.number().nullable(),
      runningOut: z.boolean(),
      policy: z.object({
        keep: z.boolean(),
        maxAgeDays: z.number().nullable(),
        maxBytes: z.number().nullable(),
        revision: z.number(),
      }),
    }),
  ),
});

const storageAlertSchema = z.object({
  subject: z.string(),
  bytes: z.number(),
  limit: z.number(),
  percent: z.number(),
  perMonth: z.number().nullable(),
  fullInDays: z.number().nullable(),
  since: z.string(),
});

const tileSchema = z.object({ current: z.number(), previous: z.number() });

export const fakeServerScriptSchema = z.object({
  answers: z.enum(["ok", "unreachable", "busy"]),
  organisation: z.string(),
  organisationId: z.string().nullable().default(FAKE_ORGANISATION_ID),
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
  insights: z
    .object({
      frictions: z.array(frictionSchema).default([]),
      conversations: z
        .object({
          conversations: z.number(),
          tasks: z.number(),
          storedBytes: z.number(),
          averageBytes: z.number(),
          byMember: z.array(
            z.object({
              memberId: z.string(),
              name: z.string().nullable(),
              conversations: z.number(),
              tasks: z.number(),
              bytes: z.number(),
            }),
          ),
          byRepo: z.array(
            z.object({
              repo: z.string().nullable(),
              conversations: z.number(),
              tasks: z.number(),
              bytes: z.number(),
            }),
          ),
        })
        .nullable()
        .default(null),
      comments: z
        .object({
          threads: z.number(),
          previousThreads: z.number(),
          comments: z.number(),
          open: z.number(),
          documents: z.number(),
          byMember: z.array(
            z.object({
              memberId: z.string(),
              name: z.string().nullable(),
              threads: z.number(),
              comments: z.number(),
            }),
          ),
          byDocument: z.array(
            z.object({
              taskId: z.string(),
              taskTitle: z.string(),
              path: z.string(),
              repo: z.string(),
              threads: z.number(),
              open: z.number(),
              lastAt: z.string(),
            }),
          ),
        })
        .nullable()
        .default(null),
      skills: z
        .object({
          skills: z.array(
            usedSkillSchema.extend({
              members: z.number(),
              byPerson: z.number(),
              byFlow: z.number(),
              byAgent: z.number(),
            }),
          ),
          flows: z.array(
            z.object({
              flow: z.string(),
              steps: z.number().nullable(),
              starts: z.number(),
              members: z.number(),
              reachedLast: z.number(),
            }),
          ),
        })
        .default({ skills: [], flows: [] }),
      overview: z
        .object({
          tiles: z.object({
            skillUses: tileSchema,
            flowStarts: tileSchema,
            frictions: tileSchema,
            conversations: tileSchema,
            comments: tileSchema,
          }),
          perDay: z.array(z.object({ day: z.string(), uses: z.number() })),
          topSkills: z.array(usedSkillSchema),
          latestFrictions: z.array(frictionSchema),
          stored: z
            .object({ bytes: z.number(), disk: diskSchema.nullable() })
            .nullable()
            .default(null),
        })
        .nullable()
        .default(null),
      load: insightsLoadSchema.nullable().default(null),
      storage: storageSchema.nullable().default(null),
      storageNumber: z.number().int().nullable().default(null),
      alerts: z.array(storageAlertSchema).default([]),
      leaving: z
        .object({ bytes: z.number(), count: z.number() })
        .default({ bytes: 0, count: 0 }),
    })
    .default({
      frictions: [],
      conversations: null,
      comments: null,
      skills: { skills: [], flows: [] },
      overview: null,
      load: null,
      storage: null,
      storageNumber: null,
      alerts: [],
      leaving: { bytes: 0, count: 0 },
    }),
  serverUpdate: z
    .object({
      way: z.enum(["none", "compose", "cloud-run"]).default("none"),
      run: serverUpdateRunSchema.nullable().default(null),
      appVersions: serverUpdateSchema.shape.appVersions.default([]),
      refusal: z
        .enum([
          "not-offered",
          "version-refused",
          "running",
          "not-allowed",
          "pinned",
          "other-image",
          "host-unreachable",
          "release-unread",
        ])
        .nullable()
        .default(null),
      migrating: z.boolean().default(false),
    })
    .default({
      way: "none",
      run: null,
      appVersions: [],
      refusal: null,
      migrating: false,
    }),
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
