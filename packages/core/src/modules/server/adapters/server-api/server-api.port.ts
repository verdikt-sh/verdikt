import type {
  AppendedSkillUses,
  AppendSkillUsesRefusal,
  ConversationChunkContent,
  ConversationCopiesPage,
  DeleteConversationCopiesRefusal,
  DocumentContent,
  DocumentKind,
  ForbiddenRefusal,
  FrictionsStored,
  FrictionUpload,
  PutConversationChunkRefusal,
  PutFrictionsRefusal,
  PutDocumentRefusal,
  ReadConversationChunkRefusal,
  ReadDocumentRefusal,
  SentDocument,
  ServerConversationCopy,
  SetStoragePolicyRefusal,
  SignInRefusal,
  SignOutDeviceRefusal,
} from "@repo/core/modules/server/domain/server/server-answer.types";
import type { DocumentUpload } from "@repo/core/modules/server/domain/server/server-call.types";
import type {
  PulledCosts,
  RemoteCostSlot,
  ServerCosts,
  SharedCostSession,
  SharedCostSlot,
} from "@repo/core/modules/server/domain/server/server-costs.types";
import type {
  InsightsComments,
  InsightsConversations,
  InsightsFilterChoices,
  InsightsFilters,
  InsightsFrictions,
  InsightsFrictionsFilters,
  InsightsLoad,
  InsightsOverview,
  InsightsPeriod,
  InsightsSkills,
  InsightsSkillsFilters,
  InsightsStorage,
  InsightsStorageFilters,
  StoragePolicyChange,
  StoragePolicyLimits,
  StoragePolicyPreview,
  StoragePolicySet,
  StorageStatus,
} from "@repo/core/modules/server/domain/server/server-insights.types";
import type {
  PullWindowInput,
  PullResult,
} from "@repo/core/modules/server/domain/server/server-sync.types";
import type { ServerUpdatesPort } from "@repo/core/modules/server/domain/server/server-update.types";
import type { ServerRole } from "@repo/core/modules/server/domain/server/server.catalog";
import type {
  ServerAnswer,
  ServerCallOptions,
  UploadCallOptions,
  ServerCompatibility,
  ServerIdentity,
  SessionKey,
} from "@repo/core/modules/server/domain/server/server.types";

export type {
  CommonRefusal,
  ServerAnswer,
  ServerCallFailure,
  ServerCallOptions,
  UploadCallOptions,
  SessionKey,
} from "@repo/core/modules/server/domain/server/server.types";
import type { loadMachineSchema } from "@repo/server-contract/load.contract";
import type { SharedFlowStepStart } from "@repo/server-contract/shared-flow-step-start";
import type { z } from "zod";

export const SERVER_API_PORT = Symbol("SERVER_API_PORT");

export type { DocumentUpload };

export type {
  SyncChange,
  SyncEpoch,
  PullSeen,
  PullWindowInput,
  SyncHistory,
  PullResult,
} from "@repo/core/modules/server/domain/server/server-sync.types";

export type {
  AppendedSkillUses,
  AppendSkillUsesRefusal,
  ConversationChunkContent,
  ConversationCopiesPage,
  DeleteConversationCopiesRefusal,
  DocumentContent,
  DocumentKind,
  ForbiddenRefusal,
  FrictionsStored,
  FrictionUpload,
  InsightsComments,
  InsightsConversations,
  InsightsFilterChoices,
  InsightsFilters,
  InsightsFrictions,
  InsightsFrictionsFilters,
  InsightsLoad,
  InsightsOverview,
  InsightsPeriod,
  InsightsSkills,
  InsightsSkillsFilters,
  InsightsStorage,
  InsightsStorageFilters,
  PutConversationChunkRefusal,
  PutFrictionsRefusal,
  PutDocumentRefusal,
  ReadConversationChunkRefusal,
  ReadDocumentRefusal,
  SentDocument,
  ServerConversationCopy,
  SignInRefusal,
  SignOutDeviceRefusal,
  SetStoragePolicyRefusal,
  StoragePolicyChange,
  StoragePolicyLimits,
  StoragePolicyPreview,
  StoragePolicySet,
  StorageStatus,
  PulledCosts,
  RemoteCostSlot,
  SharedCostSession,
  SharedCostSlot,
};

export type InspectAccessLinkRefusal = "link-unknown";

export type AcceptAccessLinkRefusal =
  | "link-used"
  | "link-expired"
  | "link-unknown"
  | "email-taken"
  | "email-required";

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
  | "document.save"
  | "taskActivity.save"
  | "automation.save"
  | "task.label"
  | "labelName.save";

export type SyncMutation = {
  id: number;
  name: SyncMutationName;
  args: Readonly<Record<string, unknown>>;
};

export type PushBatch = {
  clientId: string;
  mutations: readonly SyncMutation[];
};

export type PushCall = PushBatch & ServerCallOptions;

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

export type PullCall = PullWindowInput & ServerCallOptions;

export type UploadCall = DocumentUpload & UploadCallOptions;

export type ServerDocument = {
  id: string;
  path: string;
  contentHash: string;
  size: number;
  updatedAt: string;
};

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

export type ConversationCopiesWindow = {
  sessionIds: readonly string[];
  cursor: string | null;
};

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
  flowSteps: number | null;
  repo: string | null;
  task: string;
  session: string;
  conversation: string | null;
  model: string | null;
  effort: string | null;
};

export type PokeClosure = "signed-out" | "refused" | "lost" | "unreachable";

export interface PokeListener {
  poke(seq: number): void;
  closed(why: PokeClosure, retryAfterMs: number | null): void;
}

export interface PokeWatch {
  close(): void;
}

export interface ServerLoadPort {
  putHours(
    session: SessionKey,
    rows: readonly LoadHourUpload[],
  ): Promise<ServerAnswer<LoadHoursStored>>;
  share(session: SessionKey, shares: boolean): Promise<ServerAnswer<null>>;
}

export type SkillUsesAnswer = ServerAnswer<
  AppendedSkillUses,
  AppendSkillUsesRefusal
>;

export interface ServerSkillUsesPort {
  append(
    session: SessionKey,
    uses: readonly SharedSkillUse[],
  ): Promise<SkillUsesAnswer>;
  appendFlowStepStarts(
    session: SessionKey,
    starts: readonly SharedFlowStepStart[],
  ): Promise<SkillUsesAnswer>;
}

export interface ServerDocumentsPort {
  put(
    session: SessionKey,
    upload: UploadCall,
  ): Promise<ServerAnswer<null, PutDocumentRefusal>>;
  list(
    session: SessionKey,
    taskId: string,
  ): Promise<ServerAnswer<ServerDocument[]>>;
  read(
    session: SessionKey,
    id: string,
  ): Promise<ServerAnswer<DocumentContent, ReadDocumentRefusal>>;
}

export interface ServerFrictionsPort {
  report(
    session: SessionKey,
    frictions: readonly FrictionUpload[],
  ): Promise<ServerAnswer<FrictionsStored, PutFrictionsRefusal>>;
}

export interface ServerConversationUploadsPort {
  putChunk(
    session: SessionKey,
    chunk: ConversationChunkUpload,
  ): Promise<ServerAnswer<null, PutConversationChunkRefusal>>;
  deleteCopies(
    session: SessionKey,
    taskId: string,
  ): Promise<ServerAnswer<null, DeleteConversationCopiesRefusal>>;
}

export interface ServerConversationCopiesPort {
  list(
    session: SessionKey,
    window: ConversationCopiesWindow,
  ): Promise<ServerAnswer<ConversationCopiesPage>>;
  readChunk(
    session: SessionKey,
    chunk: { copyId: string; seq: number },
  ): Promise<
    ServerAnswer<ConversationChunkContent, ReadConversationChunkRefusal>
  >;
}

export interface ServerInsightsPort {
  filters(
    session: SessionKey,
  ): Promise<ServerAnswer<InsightsFilterChoices, ForbiddenRefusal>>;
  frictions(
    session: SessionKey,
    filters: InsightsFrictionsFilters,
  ): Promise<ServerAnswer<InsightsFrictions, ForbiddenRefusal>>;
  conversations(
    session: SessionKey,
    filters: InsightsFilters,
  ): Promise<ServerAnswer<InsightsConversations, ForbiddenRefusal>>;
  comments(
    session: SessionKey,
    filters: InsightsFilters,
  ): Promise<ServerAnswer<InsightsComments, ForbiddenRefusal>>;
  skills(
    session: SessionKey,
    filters: InsightsSkillsFilters,
  ): Promise<ServerAnswer<InsightsSkills, ForbiddenRefusal>>;
  overview(
    session: SessionKey,
    filters: InsightsFilters,
  ): Promise<ServerAnswer<InsightsOverview, ForbiddenRefusal>>;
  load(
    session: SessionKey,
    filters: InsightsFilters,
  ): Promise<ServerAnswer<InsightsLoad, ForbiddenRefusal>>;
  storage(
    session: SessionKey,
    filters: InsightsStorageFilters,
  ): Promise<ServerAnswer<InsightsStorage, ForbiddenRefusal>>;
  storageStatus(session: SessionKey): Promise<ServerAnswer<StorageStatus>>;
  previewStoragePolicy(
    session: SessionKey,
    limits: StoragePolicyLimits,
  ): Promise<ServerAnswer<StoragePolicyPreview, ForbiddenRefusal>>;
  setStoragePolicy(
    session: SessionKey,
    change: StoragePolicyChange,
  ): Promise<ServerAnswer<StoragePolicySet, SetStoragePolicyRefusal>>;
}

export interface ServerApiPort {
  readonly updates: ServerUpdatesPort;
  readonly costs: ServerCosts;
  readonly insights: ServerInsightsPort;
  readonly load: ServerLoadPort;
  readonly skillUses: ServerSkillUsesPort;
  readonly documents: ServerDocumentsPort;
  readonly frictions: ServerFrictionsPort;
  readonly conversationUploads: ServerConversationUploadsPort;
  readonly conversationCopies: ServerConversationCopiesPort;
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
    batch: PushCall,
  ): Promise<ServerAnswer<PushAnswer>>;
  pullChanges(
    session: SessionKey,
    window: PullCall,
  ): Promise<ServerAnswer<PullResult>>;
  watchPokes(session: SessionKey, listener: PokeListener): PokeWatch;
}
