import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import {
  answerOf,
  type Translation,
} from "@repo/core/modules/server/adapters/server-api/http-server-answer.mapper";
import {
  ACCEPT_ACCESS_LINK_REFUSALS,
  FORBIDDEN_REFUSALS,
  INSPECT_ACCESS_LINK_REFUSALS,
  LINK_KINDS,
  MEMBER_REFUSALS,
  DELETE_CONVERSATION_COPIES_REFUSALS,
  PUT_CONVERSATION_CHUNK_REFUSALS,
  PUT_DOCUMENT_REFUSALS,
  PUT_FRICTIONS_REFUSALS,
  READ_DOCUMENT_REFUSALS,
  REVOKE_ACCESS_LINK_REFUSALS,
  SIGN_IN_REFUSALS,
  SIGN_OUT_DEVICE_REFUSALS,
} from "@repo/core/modules/server/adapters/server-api/http-server-api.constants";
import { HttpServerConversationCopiesClient } from "@repo/core/modules/server/adapters/server-api/http-server-conversation-copies.client";
import { HttpServerConversationsClient } from "@repo/core/modules/server/adapters/server-api/http-server-conversations.client";
import { HttpServerCostsClient } from "@repo/core/modules/server/adapters/server-api/http-server-costs.client";
import { HttpServerDocumentsClient } from "@repo/core/modules/server/adapters/server-api/http-server-documents.client";
import { HttpServerFrictionsClient } from "@repo/core/modules/server/adapters/server-api/http-server-frictions.client";
import { HttpServerInsightsClient } from "@repo/core/modules/server/adapters/server-api/http-server-insights.client";
import { HttpServerLoadClient } from "@repo/core/modules/server/adapters/server-api/http-server-load.client";
import { HttpServerSkillUsesClient } from "@repo/core/modules/server/adapters/server-api/http-server-skill-uses.client";
import { knownChangesOf } from "@repo/core/modules/server/adapters/server-api/http-server-sync.mapper";
import { HttpServerUpdatesClient } from "@repo/core/modules/server/adapters/server-api/http-server-updates.client";
import type {
  AcceptAccessLinkInput,
  AcceptAccessLinkRefusal,
  ConversationChunkUpload,
  DeleteConversationCopiesRefusal,
  Device,
  DevicesSignedOut,
  DirectoryMember,
  DocumentContent,
  UploadCall,
  ForbiddenRefusal,
  FrictionUpload,
  FrictionsStored,
  InspectAccessLinkRefusal,
  InspectedAccessLink,
  IssuedAccessLink,
  Member,
  MemberRefusal,
  PokeListener,
  PokeWatch,
  PullResult,
  PullCall,
  PushAnswer,
  PushCall,
  PutConversationChunkRefusal,
  PutDocumentRefusal,
  PutFrictionsRefusal,
  ReadDocumentRefusal,
  RevokeAccessLinkRefusal,
  ServerAnswer,
  ServerApiPort,
  ServerConversationCopiesPort,
  ServerDocument,
  ServerInsightsPort,
  ServerLoadPort,
  ServerSkillUsesPort,
  SessionKey,
  SignInInput,
  SignInRefusal,
  SignOutDeviceRefusal,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  ServerHttpClient,
  type ServerHttpClientOptions,
} from "@repo/core/modules/server/adapters/server-api/server-http.client";
import { serverIdentityOf } from "@repo/core/modules/server/adapters/server-api/server-identity.mapper";
import { WsPokeClient } from "@repo/core/modules/server/adapters/server-api/ws-poke.client";
import type { ServerCosts } from "@repo/core/modules/server/domain/server/server-costs.types";
import type { ServerUpdatesPort } from "@repo/core/modules/server/domain/server/server-update.types";
import type {
  ServerCompatibility,
  ServerIdentity,
} from "@repo/core/modules/server/domain/server/server.types";
import { DOCUMENT_KINDS } from "@repo/server-contract/document-path";
import { z } from "zod";

const CALL_TIMEOUT_MS = 10_000;

const OUT_OF_ORDER = "SYNC.MUTATION_OUT_OF_ORDER";

const outOfOrderSchema = z.object({ lastMutationId: z.number().int() });

export interface HttpServerApiOptions {
  logger: Pick<LoggerPort, "warn">;
  timeoutMs?: number;
  loadClient?: ServerHttpClientOptions["loadClient"];
}

export class HttpServerApiAdapter implements ServerApiPort {
  private readonly http: ServerHttpClient;
  private readonly pokes: WsPokeClient;
  private readonly documents: HttpServerDocumentsClient;
  private readonly conversations: HttpServerConversationsClient;
  private readonly frictions: HttpServerFrictionsClient;
  public readonly costs: ServerCosts;
  public readonly insights: ServerInsightsPort;
  public readonly updates: ServerUpdatesPort;
  public readonly load: ServerLoadPort;
  public readonly skillUses: ServerSkillUsesPort;
  public readonly conversationCopies: ServerConversationCopiesPort;

  public constructor(private readonly options: HttpServerApiOptions) {
    const timeoutMs = options.timeoutMs ?? CALL_TIMEOUT_MS;
    this.http = new ServerHttpClient({ ...options, timeoutMs });
    this.documents = new HttpServerDocumentsClient(this.http);
    this.conversations = new HttpServerConversationsClient(this.http);
    this.costs = new HttpServerCostsClient(this.http, options.logger);
    this.load = new HttpServerLoadClient(this.http, options.logger);
    this.skillUses = new HttpServerSkillUsesClient(this.http, options.logger);
    this.conversationCopies = new HttpServerConversationCopiesClient(
      this.http,
      options.logger,
    );
    this.frictions = new HttpServerFrictionsClient(this.http);
    this.insights = new HttpServerInsightsClient(this.http, options.logger);
    this.updates = new HttpServerUpdatesClient(this.http, options.logger);
    this.pokes = new WsPokeClient({
      handshakeTimeoutMs: timeoutMs,
      logger: options.logger,
    });
  }

  public async compatibility(
    origin: string,
  ): Promise<ServerAnswer<ServerCompatibility>> {
    return this.answer({
      procedure: "compatibility.get",
      outcome: await this.http.compatibility(origin),
      refusals: [],
      toValue: (compatibility) => ({
        release: compatibility.server.version,
        protocol: compatibility.server.protocol,
        appFloor: {
          protocol: compatibility.app.minProtocol,
          release: compatibility.app.minVersion,
        },
        features: compatibility.features,
      }),
    });
  }

  public async signIn(
    origin: string,
    input: SignInInput,
  ): Promise<ServerAnswer<{ token: string }, SignInRefusal>> {
    return this.answer({
      procedure: "sign-in",
      outcome: await this.http.signIn(origin, input),
      refusals: SIGN_IN_REFUSALS,
      toValue: ({ token }) => ({ token }),
    });
  }

  public async me(session: SessionKey): Promise<ServerAnswer<ServerIdentity>> {
    return this.answer({
      procedure: "account.me",
      outcome: await this.http.account(session),
      refusals: [],
      toValue: serverIdentityOf,
    });
  }

  public async renameAccount(
    session: SessionKey,
    name: string,
  ): Promise<ServerAnswer<null>> {
    return this.answer({
      procedure: "account.rename",
      outcome: await this.http.renameAccount(session, name),
      refusals: [],
      toValue: () => null,
    });
  }

  public async listDevices(
    session: SessionKey,
  ): Promise<ServerAnswer<Device[]>> {
    return this.answer({
      procedure: "devices.list",
      outcome: await this.http.devices(session),
      refusals: [],
      toValue: ({ devices }) =>
        devices.map((device) => ({
          id: device.id,
          name: device.name,
          appVersion: device.appVersion,
          signedInAt: device.signedInAt,
          lastActiveAt: device.lastActiveAt,
          current: device.current,
        })),
    });
  }

  public async signOutDevice(
    session: SessionKey,
    deviceId: string,
  ): Promise<ServerAnswer<null, SignOutDeviceRefusal>> {
    return this.answer({
      procedure: "devices.signOut",
      outcome: await this.http.signOutDevice(session, deviceId),
      refusals: SIGN_OUT_DEVICE_REFUSALS,
      toValue: () => null,
    });
  }

  public async signOut(session: SessionKey): Promise<ServerAnswer<null>> {
    const account = this.answer({
      procedure: "account.me",
      outcome: await this.http.account(session),
      refusals: [],
      toValue: ({ deviceId }) => deviceId,
    });
    if (!account.ok) {
      return account;
    }
    const signedOut = await this.signOutDevice(session, account.value);
    if (signedOut.ok || signedOut.failure !== "refused") {
      return signedOut;
    }
    return "retryAfterMs" in signedOut ? signedOut : { ok: true, value: null };
  }

  public async inspectAccessLink(
    origin: string,
    token: string,
  ): Promise<ServerAnswer<InspectedAccessLink, InspectAccessLinkRefusal>> {
    return this.answer({
      procedure: "links.inspect",
      outcome: await this.http.inspectAccessLink(origin, token),
      refusals: INSPECT_ACCESS_LINK_REFUSALS,
      toValue: (link) => ({
        kind: LINK_KINDS[link.kind],
        state: link.state,
        organisation: link.organization.name,
        invitedBy: link.invitedBy,
        email: link.email,
      }),
    });
  }

  public async acceptAccessLink(
    origin: string,
    input: AcceptAccessLinkInput,
  ): Promise<ServerAnswer<{ token: string }, AcceptAccessLinkRefusal>> {
    return this.answer({
      procedure: "links.accept",
      outcome: await this.http.acceptAccessLink(origin, input),
      refusals: ACCEPT_ACCESS_LINK_REFUSALS,
      toValue: ({ sessionToken }) => ({ token: sessionToken }),
    });
  }

  public async listMembers(
    session: SessionKey,
  ): Promise<ServerAnswer<Member[], ForbiddenRefusal>> {
    return this.answer({
      procedure: "members.list",
      outcome: await this.http.members(session),
      refusals: FORBIDDEN_REFUSALS,
      toValue: ({ members }) =>
        members.map((member) => ({
          id: member.id,
          name: member.name,
          email: member.email,
          role: member.role,
          deviceCount: member.deviceCount,
        })),
    });
  }

  public async listMemberDirectory(
    session: SessionKey,
  ): Promise<ServerAnswer<DirectoryMember[]>> {
    return this.answer({
      procedure: "members.directory",
      outcome: await this.http.memberDirectory(session),
      refusals: [],
      toValue: ({ members }) =>
        members.map((member) => ({ id: member.id, name: member.name })),
    });
  }

  public async removeMember(
    session: SessionKey,
    memberId: string,
  ): Promise<ServerAnswer<DevicesSignedOut, MemberRefusal>> {
    return this.answer({
      procedure: "members.remove",
      outcome: await this.http.removeMember(session, memberId),
      refusals: MEMBER_REFUSALS,
      toValue: ({ devicesSignedOut }) => ({ devicesSignedOut }),
    });
  }

  public async resetMemberPassword(
    session: SessionKey,
    memberId: string,
  ): Promise<ServerAnswer<DevicesSignedOut, MemberRefusal>> {
    return this.answer({
      procedure: "members.resetPassword",
      outcome: await this.http.resetMemberPassword(session, memberId),
      refusals: MEMBER_REFUSALS,
      toValue: ({ devicesSignedOut }) => ({ devicesSignedOut }),
    });
  }

  public async createInvitationLink(
    session: SessionKey,
  ): Promise<ServerAnswer<IssuedAccessLink, ForbiddenRefusal>> {
    return this.answer({
      procedure: "links.createInvitation",
      outcome: await this.http.createInvitationLink(session),
      refusals: FORBIDDEN_REFUSALS,
      toValue: ({ id, url }) => ({ id, url }),
    });
  }

  public async createResetLink(
    session: SessionKey,
    memberId: string,
  ): Promise<ServerAnswer<IssuedAccessLink, MemberRefusal>> {
    return this.answer({
      procedure: "links.createReset",
      outcome: await this.http.createResetLink(session, memberId),
      refusals: MEMBER_REFUSALS,
      toValue: ({ id, url }) => ({ id, url }),
    });
  }

  public async revokeAccessLink(
    session: SessionKey,
    linkId: string,
  ): Promise<ServerAnswer<null, RevokeAccessLinkRefusal>> {
    return this.answer({
      procedure: "links.revoke",
      outcome: await this.http.revokeAccessLink(session, linkId),
      refusals: REVOKE_ACCESS_LINK_REFUSALS,
      toValue: () => null,
    });
  }

  public async pushMutations(
    session: SessionKey,
    batch: PushCall,
  ): Promise<ServerAnswer<PushAnswer>> {
    const outcome = await this.http.push(session, {
      clientId: batch.clientId,
      mutations: batch.mutations.map(({ id, name, args }) => ({
        id,
        name,
        args: { ...args },
      })),
      signal: batch.signal,
    });
    if (outcome.kind === "error" && outcome.code === OUT_OF_ORDER) {
      const known = outOfOrderSchema.safeParse(outcome.data);
      if (known.success) {
        return {
          ok: true,
          value: {
            kind: "out-of-order",
            lastMutationId: known.data.lastMutationId,
          },
        };
      }
    }
    return this.answer({
      procedure: "sync.push",
      outcome,
      refusals: [],
      toValue: ({ lastMutationId, results, reached }) => ({
        kind: "pushed",
        lastMutationId,
        reached,
        results: results.map(({ id, status, code }) => ({
          id,
          outcome: status,
          code,
        })),
      }),
    });
  }

  public async pullChanges(
    session: SessionKey,
    { after, limit, seen, signal }: PullCall,
  ): Promise<ServerAnswer<PullResult>> {
    return this.answer({
      procedure: "sync.pull",
      outcome: await this.http.pull(session, {
        after,
        limit,
        kinds: [...DOCUMENT_KINDS],
        ...(seen === undefined ? {} : { seen }),
        signal,
      }),
      refusals: [],
      toValue: (pulled) => ({
        ...pulled,
        changes: knownChangesOf(pulled.changes, this.options.logger),
      }),
    });
  }

  public watchPokes(session: SessionKey, listener: PokeListener): PokeWatch {
    return this.pokes.watch(session, listener);
  }

  public async putDocument(
    session: SessionKey,
    { sentTogether, ...upload }: UploadCall,
  ): Promise<ServerAnswer<null, PutDocumentRefusal>> {
    return this.answer({
      procedure: "documents.upload",
      outcome: await this.documents.put(session, {
        ...upload,
        sentBytes: sentTogether,
      }),
      refusals: PUT_DOCUMENT_REFUSALS,
      toValue: () => null,
    });
  }

  public async listDocuments(
    session: SessionKey,
    taskId: string,
  ): Promise<ServerAnswer<ServerDocument[]>> {
    return this.answer({
      procedure: "documents.list",
      outcome: await this.documents.list(session, taskId),
      refusals: [],
      toValue: ({ documents }) => documents,
    });
  }

  public async readDocument(
    session: SessionKey,
    id: string,
  ): Promise<ServerAnswer<DocumentContent, ReadDocumentRefusal>> {
    return this.answer({
      procedure: "documents.read",
      outcome: await this.documents.read(session, id),
      refusals: READ_DOCUMENT_REFUSALS,
      toValue: (content) => content,
    });
  }

  public async putConversationChunk(
    session: SessionKey,
    chunk: ConversationChunkUpload,
  ): Promise<ServerAnswer<null, PutConversationChunkRefusal>> {
    return this.answer({
      procedure: "conversations.appendChunk",
      outcome: await this.conversations.append(session, chunk),
      refusals: PUT_CONVERSATION_CHUNK_REFUSALS,
      toValue: () => null,
    });
  }

  public async deleteConversationCopies(
    session: SessionKey,
    taskId: string,
  ): Promise<ServerAnswer<null, DeleteConversationCopiesRefusal>> {
    return this.answer({
      procedure: "conversations.deleteCopies",
      outcome: await this.conversations.deleteCopies(session, taskId),
      refusals: DELETE_CONVERSATION_COPIES_REFUSALS,
      toValue: () => null,
    });
  }

  public async putFrictions(
    session: SessionKey,
    frictions: readonly FrictionUpload[],
  ): Promise<ServerAnswer<FrictionsStored, PutFrictionsRefusal>> {
    return this.answer({
      procedure: "frictions.report",
      outcome: await this.frictions.report(session, frictions),
      refusals: PUT_FRICTIONS_REFUSALS,
      toValue: ({ stored }) => ({ stored }),
    });
  }

  private answer<Payload, Value, Refusal extends string = never>(
    translation: Translation<Payload, Value, Refusal>,
  ): ServerAnswer<Value, Refusal> {
    return answerOf(translation, this.options.logger);
  }
}
