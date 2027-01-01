import { oc } from "@orpc/contract";
import { z } from "zod";

import { APP_LINK_KINDS } from "./electron-bridge.js";
import { SEND_KINDS, SEND_RULES } from "./send-rule.js";

export const sendKindSchema = z.enum(SEND_KINDS);

export const sendRuleSchema = z.enum(SEND_RULES);

export const serverRoleSchema = z.enum(["owner", "admin", "member"]);

export const serverLinkSchema = z.enum([
  "unchecked",
  "reachable",
  "unreachable",
]);

export const serverIncompatibilitySchema = z.strictObject({
  outdated: z.enum(["app", "server"]),
  version: z.string(),
  neededVersion: z.string(),
});

export const memberNameSchema = z.string().trim().min(1).max(64);

export const accountEmailSchema = z.string().trim().pipe(z.email());
export const organisationIdSchema = z.uuid();

export const serverConnectionSchema = z.strictObject({
  orgId: organisationIdSchema,
  organisation: z.strictObject({ name: z.string() }),
  server: z.strictObject({ origin: z.string(), host: z.string() }),
  account: z.strictObject({
    email: z.string(),
    role: serverRoleSchema,
    name: z.string().nullable(),
  }),
  link: serverLinkSchema,
  incompatibility: serverIncompatibilitySchema.nullable(),
  copiesConversations: z.boolean().nullable(),
  deletesConversations: z.boolean().nullable(),
  membersReadInsights: z.boolean().nullable(),
});

export const serverSchema = z.strictObject({
  connections: z.array(serverConnectionSchema),
  shown: organisationIdSchema.nullable(),
});

export const signedOutOrganisationsSchema = z.strictObject({
  organisations: z.array(
    z.strictObject({
      orgId: organisationIdSchema,
      name: z.string(),
      origin: z.string(),
    }),
  ),
});

export const organisationInputSchema = z.object({
  orgId: organisationIdSchema,
});

export const serverConnectedSchema = z.strictObject({
  orgId: organisationIdSchema,
});

export const connectServerInputSchema = z.object({
  server: z.string(),
  email: accountEmailSchema,
  password: z.string(),
});

export const serverDoneSchema = z.null();

export const deviceSchema = z.strictObject({
  id: z.string(),
  name: z.string().nullable(),
  appVersion: z.string().nullable(),
  signedInAt: z.string(),
  lastActiveAt: z.string(),
  current: z.boolean(),
});

export const deviceListSchema = z.strictObject({
  devices: z.array(deviceSchema),
});

export const signOutDeviceInputSchema = organisationInputSchema.extend({
  deviceId: z.string(),
});

export const accessLinkPasswordSchema = z.string().min(12).max(128);

export const openAccessLinkInputSchema = z.object({
  kind: z.enum(APP_LINK_KINDS),
  server: z.string(),
  token: z.string(),
});

export const accessLinkSchema = z.strictObject({
  kind: z.enum(["invitation", "first-admin", "reset"]),
  state: z.enum(["valid", "used", "expired", "unknown"]),
  organisation: z.strictObject({ name: z.string() }).nullable(),
  server: z.strictObject({ host: z.string(), origin: z.string().nullable() }),
  invitedBy: z.string().nullable(),
  email: z.string().nullable(),
  copiesConversations: z.boolean(),
  sendRules: z
    .array(z.strictObject({ kind: sendKindSchema, rule: sendRuleSchema }))
    .nullable(),
});

export const openedAccessLinkSchema = z.strictObject({
  kind: accessLinkSchema.shape.kind,
  server: z.strictObject({ host: z.string() }),
});

export const pendingAccessLinkSchema = z.strictObject({
  link: accessLinkSchema.nullable(),
  suggestedName: z.string().nullable(),
});

export const acceptAccessLinkInputSchema = z.object({
  email: z.string().nullable(),
  password: accessLinkPasswordSchema,
  name: memberNameSchema.nullable(),
});

export const renameAccountInputSchema = organisationInputSchema.extend({
  name: memberNameSchema,
});

export const memberSchema = z.strictObject({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  role: serverRoleSchema,
  deviceCount: z.number().int(),
  you: z.boolean(),
});

export const memberListSchema = z.strictObject({
  members: z.array(memberSchema),
});

export const memberInputSchema = organisationInputSchema.extend({
  memberId: z.string(),
});

export const devicesSignedOutSchema = z.strictObject({
  devicesSignedOut: z.number().int(),
});

export const issuedAccessLinkSchema = z.strictObject({
  id: z.string(),
  url: z.string(),
});

export const revokeAccessLinkInputSchema = organisationInputSchema.extend({
  linkId: z.string(),
});

export const serverContract = {
  get: oc.output(serverSchema),
  listSignedOut: oc.output(signedOutOrganisationsSchema),
  connect: oc.input(connectServerInputSchema).output(serverConnectedSchema),
  check: oc.input(organisationInputSchema).output(serverDoneSchema),
  listDevices: oc.input(organisationInputSchema).output(deviceListSchema),
  signOutDevice: oc.input(signOutDeviceInputSchema).output(serverDoneSchema),
  openAccessLink: oc
    .input(openAccessLinkInputSchema)
    .output(openedAccessLinkSchema),
  getAccessLink: oc.output(pendingAccessLinkSchema),
  acceptAccessLink: oc
    .input(acceptAccessLinkInputSchema)
    .output(serverConnectedSchema),
  dismissAccessLink: oc.output(serverDoneSchema),
  renameAccount: oc.input(renameAccountInputSchema).output(serverDoneSchema),
  listMembers: oc.input(organisationInputSchema).output(memberListSchema),
  removeMember: oc.input(memberInputSchema).output(devicesSignedOutSchema),
  resetMemberPassword: oc
    .input(memberInputSchema)
    .output(devicesSignedOutSchema),
  createInvitationLink: oc
    .input(organisationInputSchema)
    .output(issuedAccessLinkSchema),
  createResetLink: oc.input(memberInputSchema).output(issuedAccessLinkSchema),
  revokeAccessLink: oc
    .input(revokeAccessLinkInputSchema)
    .output(serverDoneSchema),
};

export type ServerRole = z.infer<typeof serverRoleSchema>;
export type ServerLink = z.infer<typeof serverLinkSchema>;
export type ServerIncompatibility = z.infer<typeof serverIncompatibilitySchema>;
export type ServerConnection = z.infer<typeof serverConnectionSchema>;
export type Server = z.infer<typeof serverSchema>;
export type SignedOutOrganisations = z.infer<
  typeof signedOutOrganisationsSchema
>;
export type ConnectServerInput = z.infer<typeof connectServerInputSchema>;
export type ServerDone = z.infer<typeof serverDoneSchema>;
export type OrganisationInput = z.infer<typeof organisationInputSchema>;
export type ServerConnected = z.infer<typeof serverConnectedSchema>;
export type Device = z.infer<typeof deviceSchema>;
export type DeviceList = z.infer<typeof deviceListSchema>;
export type SignOutDeviceInput = z.infer<typeof signOutDeviceInputSchema>;
export type OpenAccessLinkInput = z.infer<typeof openAccessLinkInputSchema>;
export type AccessLink = z.infer<typeof accessLinkSchema>;
export type OpenedAccessLink = z.infer<typeof openedAccessLinkSchema>;
export type PendingAccessLink = z.infer<typeof pendingAccessLinkSchema>;
export type AcceptAccessLinkInput = z.infer<typeof acceptAccessLinkInputSchema>;
export type RenameAccountInput = z.infer<typeof renameAccountInputSchema>;
export type Member = z.infer<typeof memberSchema>;
export type MemberList = z.infer<typeof memberListSchema>;
export type MemberInput = z.infer<typeof memberInputSchema>;
export type DevicesSignedOut = z.infer<typeof devicesSignedOutSchema>;
export type IssuedAccessLink = z.infer<typeof issuedAccessLinkSchema>;
export type RevokeAccessLinkInput = z.infer<typeof revokeAccessLinkInputSchema>;

export type SendKind = z.infer<typeof sendKindSchema>;

export type SendRule = z.infer<typeof sendRuleSchema>;
