import { versionedJson } from "@repo/core/libs/json/versioned-json";
import type { ServerIdentity } from "@repo/core/modules/server/domain/server/server.types";
import { z } from "zod";

export const SERVER_ROLES = ["owner", "admin", "member"] as const;

export type ServerRole = (typeof SERVER_ROLES)[number];

const keptSessionSchema = z.object({
  origin: z.string(),
  host: z.string(),
  token: z.string(),
  organisation: z.string(),
  email: z.string(),
  role: z.enum(SERVER_ROLES),
});

const judgedSessionSchema = keptSessionSchema.extend({
  incompatibility: z
    .object({
      outdated: z.enum(["app", "server"]),
      version: z.string(),
      neededVersion: z.string(),
    })
    .nullable(),
});

const organisationSessionSchema = judgedSessionSchema.extend({
  organisationId: z.string().nullable(),
  pluginRepository: z.string().nullable(),
  memberId: z.string().nullable(),
});

export const SESSION_JSON = versionedJson(keptSessionSchema)
  .nextVersion(judgedSessionSchema, (session) => ({
    ...session,
    incompatibility: null,
  }))
  .nextVersion(
    judgedSessionSchema.extend({
      organisationId: z.string().nullable(),
      memberId: z.string().nullable(),
    }),
    (session) => ({ ...session, organisationId: null, memberId: null }),
  )
  .nextVersion(organisationSessionSchema, (session) => ({
    ...session,
    pluginRepository: null,
  }))
  .nextVersion(z.record(z.string(), organisationSessionSchema), (session) =>
    session.organisationId === null
      ? {}
      : { [session.organisationId]: session },
  );

export const IDENTITY_FIELDS: readonly (keyof ServerIdentity)[] = [
  "organisation",
  "organisationId",
  "pluginRepository",
  "memberId",
  "email",
  "role",
];
