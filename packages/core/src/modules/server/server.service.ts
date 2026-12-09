import { Inject, Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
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
  type LoadHourUpload,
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
  type SessionKey,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { ServerOriginVO } from "@repo/core/modules/server/domain/server-origin/server-origin.vo";
import {
  type ConnectInput,
  keyOf,
  type OriginCall,
  type Turn,
} from "@repo/core/modules/server/domain/server/server-call.types";
import { ServerCheckedEvent } from "@repo/core/modules/server/domain/server/server-checked.event";
import { ServerStateChangedEvent } from "@repo/core/modules/server/domain/server/server-state-changed.event";
import { IDENTITY_FIELDS } from "@repo/core/modules/server/domain/server/server.catalog";
import {
  ServerKeychainUnavailableException,
  ServerSessionEndedException,
  ServerUnreachableException,
} from "@repo/core/modules/server/domain/server/server.exceptions";
import type {
  ServerCompatibility,
  ServerIdentity,
  ServerIncompatibility,
  ServerLink,
  ServerMembership,
  ServerSession,
  ServerSessionState,
} from "@repo/core/modules/server/domain/server/server.types";
import { CompatibilityDomainService } from "@repo/core/modules/server/domain/services/compatibility/compatibility.domain-service";
import {
  APPEND_SKILL_USES_REFUSALS,
  CONVERSATION_CHUNK_REFUSALS,
  PUT_DOCUMENT_REFUSALS,
  READ_DOCUMENT_REFUSALS,
  type Refusals,
  ServerAnswerDomainService,
  SIGN_OUT_DEVICE_REFUSALS,
} from "@repo/core/modules/server/domain/services/server-answer/server-answer.domain-service";
import { MemberDirectoryService } from "@repo/core/modules/server/services/member-directory/member-directory.service";
import { ServerFeaturesService } from "@repo/core/modules/server/services/server-features/server-features.service";
import { SessionSecretService } from "@repo/core/modules/server/services/session-secret/session-secret.service";

export type { Device, ServerIncompatibility, ServerLink, ServerSession };

export type { Refusals, SentConversationChunk };

@Injectable()
export class ServerService {
  private session: ServerSession | null = null;
  private generation = 0;
  private currentLink: ServerLink = "unchecked";
  private currentIncompatibility: ServerIncompatibility | null = null;
  private checking: Promise<void> | null = null;
  private checkedInThisLaunch: Promise<void> | null = null;

  public constructor(
    @Inject(SERVER_API_PORT) private readonly api: ServerApiPort,
    @Inject(DEVICE_NAME_PORT) private readonly deviceNames: DeviceNamePort,
    private readonly kept: SessionSecretService,
    private readonly compatibility: CompatibilityDomainService,
    private readonly answers: ServerAnswerDomainService,
    private readonly config: CoreConfigService,
    private readonly logger: LoggingService,
    private readonly events: EventBus,
    private readonly directory: MemberDirectoryService,
    private readonly features: ServerFeaturesService,
  ) {}

  public async current(): Promise<ServerSession | null> {
    if (this.session !== null) return this.session;
    const generation = this.generation;
    const read = await this.kept.read();
    if (generation !== this.generation) return this.session;
    if (read.state === "kept") {
      this.session = read.kept.session;
      this.currentIncompatibility = read.kept.incompatibility;
    }
    if (read.recovered) this.announceChange();
    return this.session;
  }

  public async sessionState(): Promise<ServerSessionState> {
    if ((await this.current()) !== null) return "signed-in";
    return this.kept.unreadable() ? "unreadable" : "signed-out";
  }

  public async membership(): Promise<ServerMembership | null> {
    const session = await this.current();
    if (session === null) return null;
    const { organisationId, memberId } = session;
    return organisationId === null || memberId === null
      ? null
      : { organisationId, memberId };
  }

  public async memberNames(): Promise<ReadonlyMap<string, string>> {
    return this.directory.names(await this.membership());
  }

  public async members(): Promise<readonly DirectoryMember[]> {
    return this.directory.members(await this.membership());
  }

  public async learnMembers(owners: ReadonlySet<string>): Promise<void> {
    const access = this.directory.accessOf(
      await this.current(),
      this.currentIncompatibility === null,
    );
    await this.directory.learn(access, owners);
  }

  public link(): ServerLink {
    return this.currentLink;
  }

  public async incompatibility(): Promise<ServerIncompatibility | null> {
    await this.current();
    return this.currentIncompatibility;
  }

  public check(): Promise<void> {
    if (this.checking !== null) return this.checking;
    const checking: Promise<void> = this.runCheck().finally(() => {
      if (this.checking === checking) {
        this.checking = null;
      }
      this.events.publish(new ServerCheckedEvent());
    });
    this.checking = checking;
    this.checkedInThisLaunch ??= checking.catch(() => undefined);
    return checking;
  }

  public listDevices(): Promise<Device[]> {
    return this.call((session) => this.api.listDevices(session), {});
  }

  public pushMutations(batch: PushBatch): Promise<PushAnswer> {
    return this.call((session) => this.api.pushMutations(session, batch), {});
  }

  public async pullChanges(window: PullWindow): Promise<PullResult> {
    const pull = (key: SessionKey) => this.api.pullChanges(key, window);
    const pulled = await this.call(pull, {});
    await this.directory.follow(this.session, pulled.directory);
    return pulled;
  }

  public putDocument(upload: DocumentUpload): Promise<boolean> {
    return this.call(async (session) => {
      const put = await this.api.putDocument(session, upload);
      return put.ok ? { ok: true, value: true } : put;
    }, PUT_DOCUMENT_REFUSALS);
  }

  public listDocuments(taskId: string): Promise<ServerDocument[]> {
    return this.call((session) => this.api.listDocuments(session, taskId), {});
  }

  public readDocument(id: string): Promise<DocumentContent | null> {
    const read = (key: SessionKey) => this.api.readDocument(key, id);
    return this.call(read, READ_DOCUMENT_REFUSALS);
  }

  public offers(feature: string): boolean {
    return this.features.offers(feature);
  }

  public putConversationChunk(
    chunk: ConversationChunkUpload,
  ): Promise<SentConversationChunk> {
    return this.call(async (session) => {
      const put = await this.api.putConversationChunk(session, chunk);
      return put.ok ? { ok: true, value: "stored" as const } : put;
    }, CONVERSATION_CHUNK_REFUSALS);
  }

  public putLoadHours(
    rows: readonly LoadHourUpload[],
  ): Promise<{ stored: number }> {
    return this.call((session) => this.api.putLoadHours(session, rows), {});
  }

  public appendSkillUses(
    uses: readonly SharedSkillUse[],
  ): Promise<{ stored: number; unfit: readonly string[] }> {
    const send = (key: SessionKey) => this.api.appendSkillUses(key, uses);
    return this.call(send, APPEND_SKILL_USES_REFUSALS);
  }

  public async watchPokes(listener: PokeListener): Promise<PokeWatch | null> {
    const session = await this.current();
    return session === null
      ? null
      : this.api.watchPokes(keyOf(session), listener);
  }

  public async signOutDevice(deviceId: string): Promise<void> {
    const signOut = (key: SessionKey) => this.api.signOutDevice(key, deviceId);
    await this.call(signOut, SIGN_OUT_DEVICE_REFUSALS);
  }

  public async connect(input: ConnectInput): Promise<void> {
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
    await this.adopt({ origin, token: signedIn.value.token });
  }

  public async assertCompatible(origin: string): Promise<void> {
    const compatibility = this.answers.answered(
      await this.api.compatibility(origin),
      {},
    );
    const incompatibility = this.judge(compatibility);
    if (incompatibility !== null) {
      throw this.answers.incompatible(incompatibility);
    }
    this.features.answered(origin, compatibility.features);
  }

  public async callAt<Value, Refusal extends string = never>({
    origin,
    send,
    refusals,
  }: OriginCall<Value, Refusal>): Promise<Value> {
    await this.assertCompatible(origin);
    return this.answers.answered(await send(origin), refusals);
  }

  public async adopt(key: SessionKey): Promise<void> {
    const previous = await this.current();
    const generation = this.generation;
    const me = await this.api.me(key);
    if (!me.ok) {
      await this.api.signOut(key);
      throw me.failure === "refused"
        ? this.answers.tooManyAttempts()
        : new ServerUnreachableException(
            "The server did not say who signed in",
          );
    }
    const session: ServerSession = {
      ...me.value,
      origin: key.origin,
      host: ServerOriginVO.parse(key.origin).host,
      token: key.token,
    };
    const written = await this.kept.write({
      kept: { session, incompatibility: null },
      current: () => generation === this.generation,
      onKept: () => {
        this.replaceSession(session);
        this.currentLink = "reachable";
        this.checkedInThisLaunch = Promise.resolve();
        this.announceChange();
      },
    });
    if (written === "dropped") {
      this.signOutLater(session, "the session dropped while it opened");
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
    if (previous !== null && previous.token !== key.token) {
      this.signOutLater(previous, "the replaced session");
    }
  }

  public async disconnect(): Promise<void> {
    await this.current();
    const dropped = await this.teardown();
    if (dropped !== null) {
      this.signOutLater(dropped, "the disconnected session");
    }
  }

  public async call<Value, Refusal extends string = never>(
    send: (session: SessionKey) => Promise<ServerAnswer<Value, Refusal>>,
    refusals: Refusals<Value, Refusal>,
  ): Promise<Value> {
    await (this.checkedInThisLaunch ?? this.check().catch(() => undefined));
    const turn = await this.turn();
    if (turn === null) {
      throw new ServerSessionEndedException("No session is kept");
    }
    if (this.currentIncompatibility !== null) {
      throw this.answers.incompatible(this.currentIncompatibility);
    }
    const answer = await send(keyOf(turn.session));
    if (!answer.ok && answer.failure === "refused") {
      this.setLink(turn, "reachable");
      return this.answers.answered(answer, refusals);
    }
    const answered = await this.settle(turn, answer);
    if (answered === null) {
      throw new ServerUnreachableException("The server did not answer");
    }
    return answered.value;
  }

  private async runCheck(): Promise<void> {
    const turn = await this.turn();
    if (turn === null) {
      return;
    }
    const compatibility = await this.api.compatibility(turn.session.origin);
    if (!compatibility.ok) {
      this.setLink(
        turn,
        compatibility.failure === "refused" ? "reachable" : "unreachable",
      );
      return;
    }
    this.setLink(turn, "reachable");
    if (!this.isCurrent(turn)) {
      return;
    }
    const incompatibility = this.judge(compatibility.value);
    this.features.saw(
      incompatibility === null ? compatibility.value.features : [],
    );
    await this.keepIncompatibility(turn, incompatibility);
    if (incompatibility !== null || !this.isCurrent(turn)) {
      return;
    }
    const me = await this.api.me(keyOf(turn.session));
    if (!this.isCurrent(turn)) {
      return;
    }
    const identity = await this.settle(turn, me);
    if (identity !== null && this.isCurrent(turn)) {
      await this.refresh(turn, identity.value);
    }
  }

  private settle<Value>(
    turn: Turn,
    answer: ServerAnswer<Value, string>,
  ): Promise<{ value: Value } | null> {
    if (answer.ok || answer.failure === "refused") {
      this.setLink(turn, "reachable");
      return Promise.resolve(answer.ok ? { value: answer.value } : null);
    }
    if (answer.failure !== "unauthorized") {
      this.setLink(turn, "unreachable");
      return Promise.resolve(null);
    }
    if (!this.isCurrent(turn)) {
      return Promise.reject(
        new ServerSessionEndedException("The session the call was for ended"),
      );
    }
    return this.end();
  }

  private async refresh(turn: Turn, identity: ServerIdentity): Promise<void> {
    const { session } = turn;
    if (IDENTITY_FIELDS.every((field) => session[field] === identity[field])) {
      return;
    }
    const refreshed: ServerSession = { ...session, ...identity };
    this.session = refreshed;
    this.announceChange();
    await this.keep(turn, {
      session: refreshed,
      what: "the refreshed session",
    });
  }

  private async keepIncompatibility(
    turn: Turn,
    incompatibility: ServerIncompatibility | null,
  ): Promise<void> {
    if (this.compatibility.same(this.currentIncompatibility, incompatibility)) {
      return;
    }
    this.currentIncompatibility = incompatibility;
    this.announceChange();
    await this.keep(turn, {
      session: turn.session,
      what: "the compatibility verdict",
    });
  }

  private async keep(
    turn: Turn,
    { session, what }: { session: ServerSession; what: string },
  ): Promise<void> {
    const written = await this.kept.write({
      kept: { session, incompatibility: this.currentIncompatibility },
      current: () => this.isCurrent(turn),
      onKept: null,
    });
    if (written === "unkept") {
      this.logger.warn(`the keychain did not keep ${what}`);
    }
  }

  private async end(): Promise<never> {
    await this.teardown();
    throw new ServerSessionEndedException("The server ended the session");
  }

  private async teardown(): Promise<ServerSession | null> {
    this.generation += 1;
    await this.kept.forget();
    const dropped = this.session;
    if (dropped !== null) this.forgetSession();
    return dropped;
  }

  private forgetSession(): void {
    this.replaceSession(null);
    this.currentLink = "unchecked";
    this.checkedInThisLaunch = null;
    this.announceChange();
  }

  private signOutLater(session: ServerSession, what: string): void {
    this.api.signOut(keyOf(session)).catch((err: unknown) => {
      this.logger.warn(`${what} could not be signed out`, { err });
    });
  }

  private async turn(): Promise<Turn | null> {
    await this.current();
    return this.session === null
      ? null
      : { session: this.session, generation: this.generation };
  }

  private isCurrent(turn: Turn): boolean {
    return turn.generation === this.generation;
  }

  private replaceSession(session: ServerSession | null): void {
    this.session = session;
    this.generation += 1;
    this.checking = null;
    this.currentIncompatibility = null;
    this.features.follow(session?.origin ?? null);
  }

  private setLink(turn: Turn, link: ServerLink): void {
    if (this.isCurrent(turn) && this.currentLink !== link) {
      this.currentLink = link;
      this.announceChange();
    }
  }

  private announceChange(): void {
    this.events.publish(new ServerStateChangedEvent(this.session !== null));
    const compatible = this.currentIncompatibility === null;
    void this.directory.refreshFor(this.session, compatible);
  }

  private judge(answer: ServerCompatibility): ServerIncompatibility | null {
    return this.compatibility.judge(this.config.getAppVersion(), answer);
  }
}
