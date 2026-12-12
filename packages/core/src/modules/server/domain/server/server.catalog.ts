import {
  DOCUMENT_KINDS,
  type DocumentSettings,
  sameDocumentSettings,
} from "@repo/core/libs/document-kind/document-kind";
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

const documentSettingsSchema = z.object({
  keptKinds: z.array(z.enum(DOCUMENT_KINDS)),
  maxBytes: z.number().int().min(0),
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
  )
  .nextVersion(
    z.record(
      z.string(),
      organisationSessionSchema.extend({
        documents: documentSettingsSchema.nullable(),
      }),
    ),
    (sessions) =>
      Object.fromEntries(
        Object.entries(sessions).map(([orgId, session]) => [
          orgId,
          { ...session, documents: null },
        ]),
      ),
  );

const IDENTITY_FIELDS = [
  "organisation",
  "organisationId",
  "pluginRepository",
  "memberId",
  "email",
  "role",
] as const satisfies readonly (keyof ServerIdentity)[];

function sameAnnouncedSettings(
  left: DocumentSettings | null,
  right: DocumentSettings | null,
): boolean {
  return left === null || right === null
    ? left === right
    : sameDocumentSettings(left, right);
}

export function sameIdentity(
  left: ServerIdentity,
  right: ServerIdentity,
): boolean {
  return (
    IDENTITY_FIELDS.every((field) => left[field] === right[field]) &&
    sameAnnouncedSettings(left.documents, right.documents)
  );
}
