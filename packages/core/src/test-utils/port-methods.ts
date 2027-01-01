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
} satisfies Record<MethodOf<ServerApiPort>, true>;

const SERVER_API_PARTS = {
  updates: { read: true, start: true },
  costs: { append: true, forget: true, pull: true },
  insights: {
    filters: true,
    frictions: true,
    conversations: true,
    comments: true,
    skills: true,
    overview: true,
    load: true,
  },
  storage: {
    read: true,
    status: true,
    policies: true,
    previewPolicy: true,
    setPolicy: true,
    undoPolicy: true,
    previewLimit: true,
    setLimit: true,
    breakdown: true,
  },
  sending: { rules: true, setRule: true, report: true, coverage: true },
  load: { putHours: true, share: true },
  skillUses: { append: true, appendFlowStepStarts: true },
  documents: { put: true, list: true, read: true },
  frictions: { report: true },
  conversationUploads: { putChunk: true, deleteCopies: true },
  conversationCopies: {
    list: true,
    readChunk: true,
    appendSide: true,
    listSides: true,
    markMoved: true,
  },
} satisfies {
  [Part in Exclude<keyof ServerApiPort, MethodOf<ServerApiPort>>]: Record<
    MethodOf<ServerApiPort[Part]>,
    true
  >;
};

export const PORT_METHODS: ReadonlyMap<string, readonly string[]> = new Map([
  ["SERVER_API", Object.keys(SERVER_API)],
]);

export const PORT_PARTS: ReadonlyMap<
  string,
  ReadonlyMap<string, readonly string[]>
> = new Map([
  [
    "SERVER_API",
    new Map(
      Object.entries(SERVER_API_PARTS).map(([part, methods]) => [
        part,
        Object.keys(methods),
      ]),
    ),
  ],
]);
