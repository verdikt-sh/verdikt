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
  type ConversationChunkUpload,
  type Device,
  type DirectoryMember,
  type DocumentContent,
  type DocumentUpload,
  type SharedSkillUse,
  type FrictionUpload,
  type SentFrictions,
  type PokeListener,
  type PokeWatch,
  type PullResult,
  type PullWindow,
  type PushAnswer,
  type PushBatch,
  SERVER_API_PORT,
  type ServerAnswer,
  type ServerApiPort,
  type SentConversationChunk,
  type ServerDocument,
  type ServerLoadPort,
  type SessionKey,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { ServerOriginVO } from "@repo/core/modules/server/domain/server-origin/server-origin.vo";
import {
  type ConnectInput,
  keyOf,
  type OrganisationCall,
  type OriginCall,
} from "@repo/core/modules/server/domain/server/server-call.types";
import {
  ServerKeychainUnavailableException,
  ServerOriginTakenException,
  ServerSessionEndedException,
  ServerTooOldException,
  ServerUnreachableException,
} from "@repo/core/modules/server/domain/server/server.exceptions";
import type {
  ServerConnection,
  ServerIncompatibility,
  ServerLink,
  ServerMembership,
  ServerSession,
  ServerSessionState,
} from "@repo/core/modules/server/domain/server/server.types";
import {
  APPEND_SKILL_USES_REFUSALS,
  FRICTIONS_REFUSALS,
  CONVERSATION_CHUNK_REFUSALS,
  PUT_DOCUMENT_REFUSALS,
  READ_DOCUMENT_REFUSALS,
  ServerAnswerDomainService,
  SIGN_OUT_DEVICE_REFUSALS,
} from "@repo/core/modules/server/domain/services/server-answer/server-answer.domain-service";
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
import { SessionSecretService } from "@repo/core/modules/server/services/session-secret/session-secret.service";

export type {
  Device,
  ServerConnection,
  ServerIncompatibility,
  ServerLink,
  ServerSession,
};

interface LoadCall<Value> {
  orgId: string;
  send: (
    load: ServerLoadPort,
    session: SessionKey,
  ) => Promise<ServerAnswer<Value>>;
}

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
    private readonly registry: ServerConnectionsService,
    private readonly calls: ServerCallsService,
    private readonly answers: ServerAnswerDomainService,
    private readonly config: CoreConfigService,
    private readonly directory: MemberDirectoryService,
    private readonly features: ServerFeaturesService,
    private readonly preferences: PreferenceService,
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

  public async shownOrganisation(): Promise<string | null> {
    const chosen = await this.preferences.get("currentOrganisation");
    return chosen !== null && (await this.registry.get(chosen)) !== null
      ? chosen
      : null;
  }

  public async membership(orgId: string): Promise<ServerMembership | null> {
    const memberId = (await this.registry.get(orgId))?.session.memberId;
    return memberId === undefined || memberId === null
      ? null
      : { organisationId: orgId, memberId };
  }

  public async memberNames(
    orgId: string,
  ): Promise<ReadonlyMap<string, string>> {
    return this.directory.names(await this.membership(orgId));
  }

  public async namesOfDevice(): Promise<{
    account: string | null;
    device: string;
  }> {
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
  }: {
    orgId: string;
    batch: PushBatch;
  }): Promise<PushAnswer> {
    return this.call({
      orgId,
      send: (session) => this.api.pushMutations(session, batch),
      refusals: {},
    });
  }

  public async pullChanges({
    orgId,
    window,
  }: {
    orgId: string;
    window: PullWindow;
  }): Promise<PullResult> {
    const pulled = await this.call({
      orgId,
      send: (key) => this.api.pullChanges(key, window),
      refusals: {},
    });
    const session = this.registry.peek(orgId)?.session ?? null;
    await this.directory.follow(session, pulled.directory);
    return pulled;
  }

  public putDocument({
    orgId,
    upload,
  }: {
    orgId: string;
    upload: DocumentUpload;
  }): Promise<boolean> {
    return this.call({
      orgId,
      send: async (session) => {
        const put = await this.api.putDocument(session, upload);
        return put.ok ? { ok: true, value: true } : put;
      },
      refusals: PUT_DOCUMENT_REFUSALS,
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
      send: (session) => this.api.listDocuments(session, taskId),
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
      send: (session) => this.api.readDocument(session, id),
      refusals: READ_DOCUMENT_REFUSALS,
    });
  }

  public offers(orgId: string, feature: string): boolean {
    return this.features.offers(orgId, feature);
  }

  public releaseOf(orgId: string): string | null {
    return this.features.releaseOf(orgId);
  }

  public putConversationChunk({
    orgId,
    chunk,
  }: {
    orgId: string;
    chunk: ConversationChunkUpload;
  }): Promise<SentConversationChunk> {
    return this.call({
      orgId,
      send: async (session) => {
        const put = await this.api.putConversationChunk(session, chunk);
        return put.ok ? { ok: true, value: "stored" as const } : put;
      },
      refusals: CONVERSATION_CHUNK_REFUSALS,
    });
  }

  public callLoad<Value>({ orgId, send }: LoadCall<Value>): Promise<Value> {
    return this.call({
      orgId,
      send: (session) => send(this.api.load, session),
      refusals: {},
    });
  }

  public appendSkillUses({
    orgId,
    uses,
  }: {
    orgId: string;
    uses: readonly SharedSkillUse[];
  }): Promise<{ stored: number; unfit: readonly string[] }> {
    return this.call({
      orgId,
      send: (session) => this.api.appendSkillUses(session, uses),
      refusals: APPEND_SKILL_USES_REFUSALS,
    });
  }

  public putFrictions({
    orgId,
    frictions,
  }: {
    orgId: string;
    frictions: readonly FrictionUpload[];
  }): Promise<SentFrictions> {
    return this.call({
      orgId,
      send: (session) => this.api.putFrictions(session, frictions),
      refusals: FRICTIONS_REFUSALS,
    });
  }

  public async watchPokes({
    orgId,
    listener,
  }: {
    orgId: string;
    listener: PokeListener;
  }): Promise<PokeWatch | null> {
    const state = await this.registry.get(orgId);
    return state === null
      ? null
      : this.api.watchPokes(keyOf(state.session), listener);
  }

  public async signOutDevice({
    orgId,
    deviceId,
  }: {
    orgId: string;
    deviceId: string;
  }): Promise<void> {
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

  public async adopt(key: SessionKey): Promise<{ orgId: string }> {
    const mark = this.registry.mark();
    const session = await this.signedIn(key);
    const orgId = session.organisationId;
    if (orgId === null) {
      await this.api.signOut(key);
      throw new ServerTooOldException(
        "The server did not name its organisation",
      );
    }
    const states = await this.registry.all();
    if (
      states.some((s) => s.orgId !== orgId && s.session.origin === key.origin)
    ) {
      await this.api.signOut(key);
      throw new ServerOriginTakenException(
        "The server now answers for another organisation",
      );
    }
    const previous = this.registry.peek(orgId);
    const written = await this.kept.write({
      orgId,
      kept: { session, incompatibility: null },
      current: () => !this.registry.touchedSince(orgId, mark),
      onKept: () => {
        const state = this.registry.put({
          orgId,
          session,
          incompatibility: null,
        });
        state.link = "reachable";
        state.checkedInThisLaunch = Promise.resolve();
        this.features.follow(orgId, session.origin);
        this.calls.announceChange(orgId);
      },
    });
    if (written === "dropped") {
      this.calls.signOutLater(session, "the session dropped while it opened");
      throw new ServerSessionEndedException(
        "The session was dropped while it opened",
      );
    }
    if (written === "unkept") {
      await this.api.signOut(key);
      throw new ServerKeychainUnavailableException(
        "The keychain did not keep the session",
      );
    }
    if (previous !== null && previous.session.token !== key.token) {
      this.calls.signOutLater(previous.session, "the replaced session");
    }
    await this.preferences.set("currentOrganisation", orgId);
    return { orgId };
  }

  public async disconnect(orgId: string): Promise<void> {
    await this.registry.get(orgId);
    const dropped = await this.calls.teardown(orgId);
    if (dropped !== null) {
      this.calls.signOutLater(dropped, "the disconnected session");
    }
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

  private async signedIn(key: SessionKey): Promise<ServerSession> {
    const me = await this.api.me(key);
    if (!me.ok) {
      await this.api.signOut(key);
      throw me.failure === "refused"
        ? this.answers.tooManyAttempts()
        : new ServerUnreachableException(
            "The server did not say who signed in",
          );
    }
    return {
      ...me.value,
      origin: key.origin,
      host: ServerOriginVO.parse(key.origin).host,
      token: key.token,
    };
  }
}
