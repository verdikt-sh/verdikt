import { Inject, Injectable } from "@nestjs/common";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import {
  ACCOUNT_NAME_PORT,
  type AccountNamePort,
} from "@repo/core/modules/server/adapters/account-name/account-name.port";
import {
  DEVICE_NAME_PORT,
  type DeviceNamePort,
} from "@repo/core/modules/server/adapters/device-name/device-name.port";
import {
  type Device,
  type DirectoryMember,
  type DocumentContent,
  type AppendedSkillUses,
  type AppendSkillUsesRefusal,
  type PokeListener,
  type PokeWatch,
  type PullResult,
  type PullWindowInput,
  type PushAnswer,
  type PushBatch,
  SERVER_API_PORT,
  type ServerApiPort,
  type SentDocument,
  type ServerDocument,
  type ServerConversationUploadsPort,
  type ServerFrictionsPort,
  type ServerLoadPort,
  type ServerSkillUsesPort,
  type SessionKey,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { ServerOriginVO } from "@repo/core/modules/server/domain/server-origin/server-origin.vo";
import type {
  ReadConversationChunk,
  ServerConversationCopy,
} from "@repo/core/modules/server/domain/server/server-answer.types";
import {
  type ConnectInput,
  type DocumentCall,
  keyOf,
  type OrganisationCall,
  type OrgCall,
  type OriginCall,
  type PortCall,
  type RefusablePortCall,
  type SyncCall,
} from "@repo/core/modules/server/domain/server/server-call.types";
import type { ServerCosts } from "@repo/core/modules/server/domain/server/server-costs.types";
import type { ServerUpdateStatus } from "@repo/core/modules/server/domain/server/server-update.types";
import type {
  ServerConnection,
  ServerIncompatibility,
  ServerLink,
  ServerMembership,
  ServerReach,
  ServerSession,
  ServerSessionState,
} from "@repo/core/modules/server/domain/server/server.types";
import {
  APPEND_SKILL_USES_REFUSALS,
  PUT_DOCUMENT_REFUSALS,
  READ_DOCUMENT_REFUSALS,
  ServerAnswerDomainService,
  SIGN_OUT_DEVICE_REFUSALS,
} from "@repo/core/modules/server/domain/services/server-answer/server-answer.domain-service";
import {
  type ConversationCopiesOf,
  ConversationCopiesService,
  type ServerChunkOf,
} from "@repo/core/modules/server/services/conversation-copies/conversation-copies.service";
import { MemberDirectoryService } from "@repo/core/modules/server/services/member-directory/member-directory.service";
import {
  type InsightsCall,
  ServerCallsService,
} from "@repo/core/modules/server/services/server-calls/server-calls.service";
import {
  type ConnectionState,
  ServerConnectionsService,
} from "@repo/core/modules/server/services/server-connections/server-connections.service";
import { ServerFeaturesService } from "@repo/core/modules/server/services/server-features/server-features.service";
import { ServerOfferedService } from "@repo/core/modules/server/services/server-offered/server-offered.service";
import { ServerUpdatesService } from "@repo/core/modules/server/services/server-updates/server-updates.service";
import {
  type HolderSource,
  SessionAdoptionService,
} from "@repo/core/modules/server/services/session-adoption/session-adoption.service";
import { SessionSecretService } from "@repo/core/modules/server/services/session-secret/session-secret.service";

export type {
  Device,
  HolderSource,
  ServerConnection,
  ServerConversationCopy,
  ServerIncompatibility,
  ServerLink,
  ServerSession,
  ServerUpdateStatus,
};

type NamesOfDevice = { account: string | null; device: string };

function connectionOf(state: ConnectionState): ServerConnection {
  const { orgId, session, link, incompatibility } = state;
  return { orgId, session, link, incompatibility };
}

@Injectable()
export class ServerService {
  public constructor(
    @Inject(SERVER_API_PORT) private readonly api: ServerApiPort,
    @Inject(DEVICE_NAME_PORT) private readonly deviceNames: DeviceNamePort,
    @Inject(ACCOUNT_NAME_PORT) private readonly accountNames: AccountNamePort,
    private readonly kept: SessionSecretService,
    private readonly adoption: SessionAdoptionService,
    private readonly registry: ServerConnectionsService,
    private readonly calls: ServerCallsService,
    private readonly answers: ServerAnswerDomainService,
    private readonly config: CoreConfigService,
    private readonly directory: MemberDirectoryService,
    private readonly features: ServerFeaturesService,
    private readonly preferences: PreferenceService,
    private readonly copies: ConversationCopiesService,
    public readonly updates: ServerUpdatesService,
    public readonly offered: ServerOfferedService,
  ) {}

  public async connections(): Promise<ServerConnection[]> {
    return (await this.registry.all()).map(connectionOf);
  }

  public async connection(orgId: string): Promise<ServerConnection | null> {
    const state = await this.registry.get(orgId);
    return state === null ? null : connectionOf(state);
  }

  public async sessionState(): Promise<ServerSessionState> {
    if ((await this.registry.all()).length > 0) return "signed-in";
    return this.kept.unreadable() ? "unreadable" : "signed-out";
  }

  public hasUnreadableSession(): Promise<boolean> {
    return this.registry.hasUnreadable();
  }

  public async shownOrganisation(): Promise<string | null> {
    const chosen = await this.preferences.get("currentOrganisation");
    return chosen !== null && (await this.registry.get(chosen)) !== null
      ? chosen
      : null;
  }

  public async membership(orgId: string): Promise<ServerMembership | null> {
    const memberId = (await this.registry.get(orgId))?.session.memberId ?? null;
    return memberId === null ? null : { organisationId: orgId, memberId };
  }

  public async memberNames(
    orgId: string,
  ): Promise<ReadonlyMap<string, string>> {
    return this.directory.names(await this.membership(orgId));
  }

  public async namesOfDevice(): Promise<NamesOfDevice> {
    const [account, device] = await Promise.all([
      this.accountNames.read(),
      this.deviceNames.read(),
    ]);
    return { account, device };
  }

  public async namesToHide(orgId: string): Promise<string[]> {
    const membership = await this.membership(orgId);
    if (membership !== null && (await this.memberNames(orgId)).size === 0) {
      const owners = new Set([membership.memberId]);
      await this.learnMembers({ orgId, owners });
    }
    return [...(await this.memberNames(orgId)).values()];
  }

  public async members(orgId: string): Promise<readonly DirectoryMember[]> {
    return this.directory.members(await this.membership(orgId));
  }

  public async learnMembers({
    orgId,
    owners,
  }: {
    orgId: string;
    owners: ReadonlySet<string>;
  }): Promise<void> {
    const state = await this.registry.get(orgId);
    const access = this.directory.accessOf(
      state?.session ?? null,
      state?.incompatibility === null,
    );
    await this.directory.learn(access, owners);
  }

  public check(orgId: string): Promise<void> {
    return this.calls.check(orgId);
  }

  public async checkOffer(orgId: string): Promise<void> {
    await this.check(orgId);
    if (this.reachOf(orgId)?.knowsOffer === false) {
      await this.check(orgId);
    }
  }

  public renewReaches(): void {
    this.registry.renewReaches();
  }

  public async checkAll(): Promise<void> {
    const states = await this.registry.all();
    await Promise.all(states.map((state) => this.check(state.orgId)));
  }

  public listDevices(orgId: string): Promise<Device[]> {
    return this.call({
      orgId,
      send: (session) => this.api.listDevices(session),
      refusals: {},
    });
  }

  public pushMutations({
    orgId,
    batch,
    signal,
  }: SyncCall<{ batch: PushBatch }>): Promise<PushAnswer> {
    return this.call({
      orgId,
      send: (session) => this.api.pushMutations(session, { ...batch, signal }),
      refusals: {},
      tellsFailures: true,
      signal,
    });
  }

  public async pullChanges({
    orgId,
    window,
    signal,
  }: SyncCall<{ window: PullWindowInput }>): Promise<PullResult> {
    const pulled = await this.call({
      orgId,
      send: (key) => this.api.pullChanges(key, { ...window, signal }),
      refusals: {},
      tellsFailures: true,
      signal,
    });
    const session = this.registry.peek(orgId)?.session ?? null;
    await this.directory.follow(session, pulled.directory);
    return pulled;
  }

  public putDocument({
    orgId,
    upload,
    signal,
    sentTogether,
  }: DocumentCall): Promise<SentDocument> {
    return this.call({
      orgId,
      send: async (session) => {
        const put = await this.api.documents.put(session, {
          ...upload,
          signal,
          sentTogether,
        });
        return put.ok ? { ok: true, value: "stored" as const } : put;
      },
      refusals: PUT_DOCUMENT_REFUSALS,
      tellsFailures: true,
      signal,
    });
  }

  public listDocuments({
    orgId,
    taskId,
  }: {
    orgId: string;
    taskId: string;
  }): Promise<ServerDocument[]> {
    return this.call({
      orgId,
      send: (session) => this.api.documents.list(session, taskId),
      refusals: {},
    });
  }

  public readDocument({
    orgId,
    id,
  }: {
    orgId: string;
    id: string;
  }): Promise<DocumentContent | null> {
    return this.call({
      orgId,
      send: (session) => this.api.documents.read(session, id),
      refusals: READ_DOCUMENT_REFUSALS,
    });
  }

  public offers(orgId: string, feature: string): boolean {
    return this.features.offers(orgId, feature);
  }

  public offersAt(origin: string, feature: string): boolean {
    return this.features.offersAt(origin, feature);
  }

  public reachOf(orgId: string): ServerReach | null {
    const state = this.registry.peek(orgId);
    return state?.link === "reachable"
      ? {
          id: state.reach,
          knowsOffer:
            state.offerSeenIn === state.reach &&
            this.features.releaseOf(orgId) !== null,
        }
      : null;
  }

  public releaseOf(orgId: string): string | null {
    return this.features.releaseOf(orgId);
  }

  public callConversationUploads<Value, Refusal extends string>(
    call: RefusablePortCall<ServerConversationUploadsPort, Value, Refusal>,
  ): Promise<Value> {
    return this.callPart(this.api.conversationUploads, call);
  }

  public conversationCopies(
    of: ConversationCopiesOf,
  ): Promise<readonly ServerConversationCopy[] | "not-offered"> {
    return this.copies.list(of);
  }

  public readConversationChunk(
    chunk: ServerChunkOf,
  ): Promise<ReadConversationChunk> {
    return this.copies.readChunk(chunk);
  }

  public callLoad<Value>(
    call: PortCall<ServerLoadPort, Value>,
  ): Promise<Value> {
    return this.callPart(this.api.load, { ...call, refusals: {} });
  }

  public callCosts<Value>(call: PortCall<ServerCosts, Value>): Promise<Value> {
    return this.callPart(this.api.costs, { ...call, refusals: {} });
  }

  public callSkillUses(
    call: PortCall<
      ServerSkillUsesPort,
      AppendedSkillUses,
      AppendSkillUsesRefusal
    >,
  ): Promise<AppendedSkillUses> {
    return this.callPart(this.api.skillUses, {
      ...call,
      refusals: APPEND_SKILL_USES_REFUSALS,
    });
  }

  public callFrictions<Value, Refusal extends string>(
    call: RefusablePortCall<ServerFrictionsPort, Value, Refusal>,
  ): Promise<Value> {
    return this.callPart(this.api.frictions, call);
  }

  public async watchPokes({
    orgId,
    listener,
  }: OrgCall<{ listener: PokeListener }>): Promise<PokeWatch | null> {
    const state = await this.registry.get(orgId);
    return state === null
      ? null
      : this.api.watchPokes(keyOf(state.session), listener);
  }

  public async signOutDevice({
    orgId,
    deviceId,
  }: OrgCall<{ deviceId: string }>): Promise<void> {
    await this.call({
      orgId,
      send: (session) => this.api.signOutDevice(session, deviceId),
      refusals: SIGN_OUT_DEVICE_REFUSALS,
    });
  }

  public async connect(input: ConnectInput): Promise<{ orgId: string }> {
    const { origin } = ServerOriginVO.parse(input.server);
    await this.assertCompatible(origin);
    const signedIn = await this.api.signIn(origin, {
      email: input.email,
      password: input.password,
      deviceName: await this.deviceNames.read(),
      appVersion: this.config.getAppVersion(),
    });
    if (!signedIn.ok) {
      throw this.answers.signInFailure(signedIn);
    }
    return this.adopt({ origin, token: signedIn.value.token });
  }

  public async assertCompatible(origin: string): Promise<void> {
    const compatibility = this.answers.answered(
      await this.api.compatibility(origin),
      {},
    );
    const incompatibility = this.calls.judge(compatibility);
    if (incompatibility !== null) {
      throw this.answers.incompatible(incompatibility);
    }
    this.features.answered(origin, compatibility);
  }

  public async callAt<Value, Refusal extends string = never>({
    origin,
    send,
    refusals,
  }: OriginCall<Value, Refusal>): Promise<Value> {
    await this.assertCompatible(origin);
    return this.answers.answered(await send(origin), refusals);
  }

  public adopt(key: SessionKey): Promise<{ orgId: string }> {
    return this.adoption.adopt(key);
  }

  public answerHoldersWith(source: HolderSource): void {
    this.adoption.answerHoldersWith(source);
  }

  public async disconnect(orgId: string): Promise<void> {
    await this.calls.disconnect(orgId, () => false);
  }

  public disconnectUnlessOpened(orgId: string): Promise<boolean> {
    return this.adoption.disconnectUnlessOpened(orgId);
  }

  public callInsights<Value, Refusal extends string = never>(
    call: InsightsCall<Value, Refusal>,
  ): Promise<Value> {
    return this.calls.callInsights(call);
  }

  public call<Value, Refusal extends string = never>(
    call: OrganisationCall<Value, Refusal>,
  ): Promise<Value> {
    return this.calls.call(call);
  }

  private callPart<Port, Value, Refusal extends string>(
    part: Port,
    { orgId, send, refusals }: RefusablePortCall<Port, Value, Refusal>,
  ): Promise<Value> {
    return this.call({
      orgId,
      send: (session) => send(part, session),
      refusals,
    });
  }
}
