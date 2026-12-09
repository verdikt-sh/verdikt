import type { ServerRole } from "@repo/core/modules/server/domain/server/server.catalog";
import type {
  ServerAnswer,
  ServerCompatibility,
  ServerIdentity,
  SessionKey,
} from "@repo/core/modules/server/domain/server/server.types";

export type {
  CommonRefusal,
  ServerAnswer,
  SessionKey,
} from "@repo/core/modules/server/domain/server/server.types";
import type { loadMachineSchema } from "@repo/server-contract/load.contract";
import type { z } from "zod";

export const SERVER_API_PORT = Symbol("SERVER_API_PORT");

export type SignInRefusal = "credentials" | "email-invalid" | "bad-request";

export type SignOutDeviceRefusal = "device-gone";

export type InspectAccessLinkRefusal = "link-unknown";

export type AcceptAccessLinkRefusal =
  | "link-used"
  | "link-expired"
  | "link-unknown"
  | "email-taken"
  | "email-required";

export type ForbiddenRefusal = "forbidden";

export type MemberRefusal = "forbidden" | "member-gone";

export type RevokeAccessLinkRefusal = "forbidden" | "link-unknown";

export type SignInInput = {
  email: string;
  password: string;
  deviceName: string;
  appVersion: string;
};

export type Device = {
  id: string;
  name: string | null;
  appVersion: string | null;
  signedInAt: string;
  lastActiveAt: string;
  current: boolean;
};

export type InspectedAccessLink = {
  kind: "invitation" | "first-admin" | "reset";
  state: "valid" | "used" | "expired";
  organisation: string;
  invitedBy: string | null;
  email: string | null;
};

export type AcceptAccessLinkInput = {
  token: string;
  email: string | null;
  password: string;
  deviceName: string;
  appVersion: string;
  name: string | null;
};

export type Member = {
  id: string;
  name: string;
  email: string;
  role: ServerRole;
  deviceCount: number;
};

export type DirectoryMember = { id: string; name: string };

export type IssuedAccessLink = { id: string; url: string };

export type DevicesSignedOut = { devicesSignedOut: number };

export type SyncMutationName =
  | "task.save"
  | "commentThread.save"
  | "commentThread.resolve"
  | "comment.save"
  | "document.save";

export type SyncMutation = {
  id: number;
  name: SyncMutationName;
  args: Readonly<Record<string, unknown>>;
};

export type PushBatch = {
  clientId: string;
  mutations: readonly SyncMutation[];
};

export type PushOutcome = "applied" | "already-applied" | "refused";

export type PushedMutation = {
  id: number;
  outcome: PushOutcome;
  code: string | null;
};

export type PushAnswer =
  | {
      kind: "pushed";
      lastMutationId: number;
      results: readonly PushedMutation[];
      reached: number;
    }
  | { kind: "out-of-order"; lastMutationId: number };

export type SyncTable = "task" | "comment_thread" | "comment" | "document";

export type SyncChange = {
  seq: number;
  table: SyncTable;
  row: Readonly<Record<string, unknown>>;
};

export type PullWindow = { after: number; limit: number };

export type PullResult = {
  changes: readonly SyncChange[];
  cursor: number;
  reached: number;
  more: boolean;
  directory: number | null;
};

export type DocumentKind = "markdown" | "html";

export type DocumentUpload = { hash: string; bytes: Uint8Array };

export type PutDocumentRefusal = "hash-mismatch" | "not-text";

export type ServerDocument = {
  id: string;
  path: string;
  contentHash: string;
  size: number;
  updatedAt: string;
};

export type DocumentContent = { kind: DocumentKind; bytes: Uint8Array };

export type ReadDocumentRefusal = "document-gone";

export type ConversationChunkUpload = {
  copyId: string;
  conversationId: string;
  sessionId: string;
  taskId: string;
  seq: number;
  start: number;
  hash: string;
  gzip: Uint8Array;
};

export type PutConversationChunkRefusal =
  | "hash-mismatch"
  | "too-large"
  | "conflict"
  | "store-full";

export type SentConversationChunk = "stored" | PutConversationChunkRefusal;

export type LoadHourMachine = z.infer<typeof loadMachineSchema>;

export type LoadHourUpload = {
  hour: string;
  subject: string;
  subjectKey: string;
  part: string;
  repoName: string | null;
  repoRemote: string | null;
  taskId: string | null;
  cpuMedian: number;
  cpuPeak: number;
  memoryMedian: number;
  memoryPeak: number;
  minutes: number;
  versions: string[];
  commits: string[];
  skills: string[];
  flows: string[];
  machine: LoadHourMachine;
};

export type LoadHoursStored = { stored: number };

export type SharedSkillUse = {
  id: string;
  at: string;
  skill: string;
  level: string;
  caller: string;
  flow: string | null;
  flowLevel: string | null;
  flowRun: string | null;
  flowStep: number | null;
  repo: string | null;
  task: string;
  session: string;
  conversation: string | null;
  model: string | null;
  effort: string | null;
};

export type AppendedSkillUses = { stored: number; unfit: readonly string[] };

export type AppendSkillUsesRefusal = "invalid";

export type FrictionUpload = {
  id: string;
  reportedAt: string;
  sentence: string;
  taskId: string;
  sessionId: string;
  repo: { name: string; remote: string | null };
  model: string | null;
  claudeCodeVersion: string | null;
};

export type FrictionsStored = { stored: number };

export type PutFrictionsRefusal = "invalid";

export type SentFrictions = FrictionsStored | PutFrictionsRefusal;

export type PokeClosure = "signed-out" | "refused" | "lost" | "unreachable";

export interface PokeListener {
  poke(seq: number): void;
  closed(why: PokeClosure, retryAfterMs: number | null): void;
}

export interface PokeWatch {
  close(): void;
}

export interface ServerApiPort {
  compatibility(origin: string): Promise<ServerAnswer<ServerCompatibility>>;
  signIn(
    origin: string,
    input: SignInInput,
  ): Promise<ServerAnswer<{ token: string }, SignInRefusal>>;
  me(session: SessionKey): Promise<ServerAnswer<ServerIdentity>>;
  renameAccount(session: SessionKey, name: string): Promise<ServerAnswer<null>>;
  listDevices(session: SessionKey): Promise<ServerAnswer<Device[]>>;
  signOutDevice(
    session: SessionKey,
    deviceId: string,
  ): Promise<ServerAnswer<null, SignOutDeviceRefusal>>;
  signOut(session: SessionKey): Promise<ServerAnswer<null>>;
  inspectAccessLink(
    origin: string,
    token: string,
  ): Promise<ServerAnswer<InspectedAccessLink, InspectAccessLinkRefusal>>;
  acceptAccessLink(
    origin: string,
    input: AcceptAccessLinkInput,
  ): Promise<ServerAnswer<{ token: string }, AcceptAccessLinkRefusal>>;
  listMembers(
    session: SessionKey,
  ): Promise<ServerAnswer<Member[], ForbiddenRefusal>>;
  listMemberDirectory(
    session: SessionKey,
  ): Promise<ServerAnswer<DirectoryMember[]>>;
  removeMember(
    session: SessionKey,
    memberId: string,
  ): Promise<ServerAnswer<DevicesSignedOut, MemberRefusal>>;
  resetMemberPassword(
    session: SessionKey,
    memberId: string,
  ): Promise<ServerAnswer<DevicesSignedOut, MemberRefusal>>;
  createInvitationLink(
    session: SessionKey,
  ): Promise<ServerAnswer<IssuedAccessLink, ForbiddenRefusal>>;
  createResetLink(
    session: SessionKey,
    memberId: string,
  ): Promise<ServerAnswer<IssuedAccessLink, MemberRefusal>>;
  revokeAccessLink(
    session: SessionKey,
    linkId: string,
  ): Promise<ServerAnswer<null, RevokeAccessLinkRefusal>>;
  pushMutations(
    session: SessionKey,
    batch: PushBatch,
  ): Promise<ServerAnswer<PushAnswer>>;
  pullChanges(
    session: SessionKey,
    window: PullWindow,
  ): Promise<ServerAnswer<PullResult>>;
  watchPokes(session: SessionKey, listener: PokeListener): PokeWatch;
  putDocument(
    session: SessionKey,
    upload: DocumentUpload,
  ): Promise<ServerAnswer<null, PutDocumentRefusal>>;
  listDocuments(
    session: SessionKey,
    taskId: string,
  ): Promise<ServerAnswer<ServerDocument[]>>;
  readDocument(
    session: SessionKey,
    id: string,
  ): Promise<ServerAnswer<DocumentContent, ReadDocumentRefusal>>;
  putConversationChunk(
    session: SessionKey,
    chunk: ConversationChunkUpload,
  ): Promise<ServerAnswer<null, PutConversationChunkRefusal>>;
  putLoadHours(
    session: SessionKey,
    rows: readonly LoadHourUpload[],
  ): Promise<ServerAnswer<LoadHoursStored>>;
  appendSkillUses(
    session: SessionKey,
    uses: readonly SharedSkillUse[],
  ): Promise<ServerAnswer<AppendedSkillUses, AppendSkillUsesRefusal>>;

  putFrictions(
    session: SessionKey,
    frictions: readonly FrictionUpload[],
  ): Promise<ServerAnswer<FrictionsStored, PutFrictionsRefusal>>;
}
