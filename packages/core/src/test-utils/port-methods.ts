import type { ServerApiPort } from "@repo/core/modules/server/adapters/server-api/server-api.port";

type MethodOf<Port> = {
  [Name in keyof Port]: Port[Name] extends (...args: never[]) => unknown
    ? Name
    : never;
}[keyof Port];

const SERVER_API = {
  compatibility: true,
  signIn: true,
  me: true,
  renameAccount: true,
  listDevices: true,
  signOutDevice: true,
  signOut: true,
  inspectAccessLink: true,
  acceptAccessLink: true,
  listMembers: true,
  listMemberDirectory: true,
  removeMember: true,
  resetMemberPassword: true,
  createInvitationLink: true,
  createResetLink: true,
  revokeAccessLink: true,
  pushMutations: true,
  pullChanges: true,
  watchPokes: true,
  putDocument: true,
  listDocuments: true,
  readDocument: true,
  putConversationChunk: true,
  deleteConversationCopies: true,
  putFrictions: true,
} satisfies Record<MethodOf<ServerApiPort>, true>;

export const PORT_METHODS: ReadonlyMap<string, readonly string[]> = new Map([
  ["SERVER_API", Object.keys(SERVER_API)],
]);
