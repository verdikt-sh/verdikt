import { z } from "zod";

import { serverProcedure } from "./access.js";
import { memberNameSchema, memberSchema } from "./account.contract.js";
import { SERVER_ERROR_CODES, linkErrors, memberErrors } from "./errors.js";
import { memberIdSchema, memberTargetErrors } from "./members.contract.js";
import { sendRuleRowSchema } from "./sending.contract.js";
import { APP_VERSION_MAX_LENGTH, DEVICE_NAME_MAX_LENGTH } from "./sign-in.js";

export const LINK_KINDS = ["invite", "reset", "first-admin"] as const;

export const LINK_STATES = ["valid", "used", "expired"] as const;

export const LINK_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export const PASSWORD_LENGTH = { min: 12, max: 128 } as const;

const tokenSchema = z.string().regex(LINK_TOKEN_PATTERN);

export const issuedLinkSchema = z.object({
  id: z.string(),
  url: z.string(),
  expiresAt: z.iso.datetime(),
});

export const inspectedLinkSchema = z.object({
  kind: z.enum(LINK_KINDS).catch("invite"),
  state: z.enum(LINK_STATES).catch("expired"),
  organization: z.object({ name: z.string() }),
  server: z.object({ url: z.string() }),
  invitedBy: z.string().nullable(),
  email: z.string().nullable(),
  sendRules: z.array(sendRuleRowSchema).optional(),
});

export const acceptedLinkSchema = z.object({
  sessionToken: z.string(),
  expiresAt: z.iso.datetime(),
  member: memberSchema,
});

export const linksContract = {
  createInvitation: serverProcedure
    .meta({ access: { permission: "member:invite" } })
    .route({ method: "POST", path: "/links/invitation" })
    .input(z.object({ email: z.email().max(320).optional() }))
    .output(issuedLinkSchema),
  createReset: serverProcedure
    .meta({ access: { permission: "member:reset" } })
    .route({ method: "POST", path: "/links/reset" })
    .errors(memberTargetErrors)
    .input(memberIdSchema)
    .output(issuedLinkSchema),
  revoke: serverProcedure
    .meta({ access: { permission: "member:invite" } })
    .route({ method: "POST", path: "/links/revoke" })
    .errors({
      [SERVER_ERROR_CODES.LINK_NOT_FOUND]:
        linkErrors[SERVER_ERROR_CODES.LINK_NOT_FOUND],
    })
    .input(z.object({ linkId: z.string().min(1).max(64) }))
    .output(z.object({})),
  inspect: serverProcedure
    .meta({ access: "public" })
    .route({ method: "POST", path: "/links/inspect" })
    .errors({
      [SERVER_ERROR_CODES.LINK_NOT_FOUND]:
        linkErrors[SERVER_ERROR_CODES.LINK_NOT_FOUND],
    })
    .input(z.object({ token: tokenSchema }))
    .output(inspectedLinkSchema),
  accept: serverProcedure
    .meta({ access: "public" })
    .route({ method: "POST", path: "/links/accept" })
    .errors({ ...linkErrors, ...memberErrors })
    .input(
      z.object({
        token: tokenSchema,
        email: z.email().max(320).optional(),
        name: memberNameSchema.optional(),
        password: z.string().min(PASSWORD_LENGTH.min).max(PASSWORD_LENGTH.max),
        deviceName: z.string().min(1).max(DEVICE_NAME_MAX_LENGTH),
        appVersion: z.string().min(1).max(APP_VERSION_MAX_LENGTH),
      }),
    )
    .output(acceptedLinkSchema),
};

export type IssuedLink = z.infer<typeof issuedLinkSchema>;

export type InspectedLink = z.infer<typeof inspectedLinkSchema>;

export type AcceptedLink = z.infer<typeof acceptedLinkSchema>;

export type LinkKind = (typeof LINK_KINDS)[number];

export type LinkState = (typeof LINK_STATES)[number];
