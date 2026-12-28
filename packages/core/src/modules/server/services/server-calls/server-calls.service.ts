import { Inject, Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { leftOf } from "@repo/core/libs/async/versioned-stream";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  SERVER_API_PORT,
  type ServerAnswer,
  type ServerApiPort,
  type ServerInsightsPort,
  type SessionKey,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  keyOf,
  type OrganisationCall,
  type Turn,
} from "@repo/core/modules/server/domain/server/server-call.types";
import { ServerCheckedEvent } from "@repo/core/modules/server/domain/server/server-checked.event";
import { ServerStateChangedEvent } from "@repo/core/modules/server/domain/server/server-state-changed.event";
import type { ServerUpdatesPort } from "@repo/core/modules/server/domain/server/server-update.types";
import { sameIdentity } from "@repo/core/modules/server/domain/server/server.catalog";
import {
  ServerCallFailedException,
  ServerSessionEndedException,
  ServerTooOldException,
  ServerUnreachableException,
} from "@repo/core/modules/server/domain/server/server.exceptions";
import type {
  ServerCompatibility,
  ServerIdentity,
  ServerIncompatibility,
  ServerLink,
  ServerSession,
} from "@repo/core/modules/server/domain/server/server.types";
import { CompatibilityDomainService } from "@repo/core/modules/server/domain/services/compatibility/compatibility.domain-service";
import {
  type Refusals,
  ServerAnswerDomainService,
} from "@repo/core/modules/server/domain/services/server-answer/server-answer.domain-service";
import { appCompatibility } from "@repo/core/modules/server/server.config";
import { MemberDirectoryService } from "@repo/core/modules/server/services/member-directory/member-directory.service";
import { ServerConnectionsService } from "@repo/core/modules/server/services/server-connections/server-connections.service";
import { ServerFeaturesService } from "@repo/core/modules/server/services/server-features/server-features.service";
import { SessionSecretService } from "@repo/core/modules/server/services/session-secret/session-secret.service";
import {
  INSIGHTS_FEATURE,
  SERVER_UPDATE_FEATURE,
} from "@repo/server-contract/protocol";

interface OfferedCall<Port, Value, Refusal extends string> {
  orgId: string;
  send: (
    port: Port,
    session: SessionKey,
  ) => Promise<ServerAnswer<Value, Refusal>>;
  refusals: Refusals<Value, Refusal>;
}

export type InsightsCall<Value, Refusal extends string> = OfferedCall<
  ServerInsightsPort,
  Value,
  Refusal
>;

export type UpdatesCall<Value, Refusal extends string> = OfferedCall<
  ServerUpdatesPort,
  Value,
  Refusal
>;

interface OfferedFeature<Port> {
  feature: string;
  port: Port;
  missing: string;
}

export type FeatureOffer = "not-offered" | "offered" | "unreachable";

@Injectable()
export class ServerCallsService {
  public constructor(
    @Inject(SERVER_API_PORT) private readonly api: ServerApiPort,
    private readonly kept: SessionSecretService,
    private readonly registry: ServerConnectionsService,
    private readonly compatibility: CompatibilityDomainService,
    private readonly answers: ServerAnswerDomainService,
    private readonly config: CoreConfigService,
    private readonly logger: LoggingService,
    private readonly events: EventBus,
    private readonly directory: MemberDirectoryService,
    private readonly features: ServerFeaturesService,
  ) {}

  public async check(orgId: string): Promise<void> {
    const state = await this.registry.get(orgId);
    if (state === null) {
      this.events.publish(new ServerCheckedEvent(orgId));
      return;
    }
    if (state.checking !== null) {
      return state.checking;
    }
    const checking: Promise<void> = this.runCheck(
      this.registry.turn(state),
    ).finally(() => {
      if (state.checking === checking) {
        state.checking = null;
      }
      this.events.publish(new ServerCheckedEvent(orgId));
    });
    state.checking = checking;
    state.checkedInThisLaunch ??= checking.catch(() => undefined);
    return checking;
  }

  public async call<Value, Refusal extends string = never>({
    orgId,
    send,
    refusals,
    tellsFailures = false,
    signal,
  }: OrganisationCall<Value, Refusal>): Promise<Value> {
    const known = await this.registry.get(orgId);
    if (known !== null) {
      const checked =
        known.checkedInThisLaunch ?? this.check(orgId).catch(() => undefined);
      await (signal === undefined
        ? checked
        : Promise.race([checked, leftOf(signal)]));
    }
    if (signal?.aborted === true) {
      throw new ServerCallFailedException("The call was stopped", "stopped");
    }
    const state = this.registry.peek(orgId);
    if (state === null) {
      throw new ServerSessionEndedException("No session is kept");
    }
    if (state.incompatibility !== null) {
      throw this.answers.incompatible(state.incompatibility);
    }
    const turn = this.registry.turn(state);
    const answer = await send(keyOf(turn.session));
    if (!answer.ok && answer.failure === "refused") {
      this.setLink(turn, "reachable");
      return this.answers.answered(answer, refusals);
    }
    if (
      tellsFailures &&
      !answer.ok &&
      answer.failure === "unreachable" &&
      "cause" in answer
    ) {
      throw new ServerCallFailedException(
        "The call to the server failed",
        answer.cause,
      );
    }
    const answered = await this.settle(turn, answer);
    if (answered === null) {
      throw new ServerUnreachableException("The server did not answer");
    }
    return answered.value;
  }

  private async runCheck(turn: Turn): Promise<void> {
    const compatibility = await this.api.compatibility(turn.session.origin);
    if (!compatibility.ok) {
      this.setLink(
        turn,
        compatibility.failure === "refused" ? "reachable" : "unreachable",
      );
      return;
    }
    this.setLink(turn, "reachable");
    if (!this.registry.isCurrent(turn)) {
      return;
    }
    const incompatibility = this.judge(compatibility.value);
    this.features.saw(turn.orgId, {
      release: compatibility.value.release,
      features: incompatibility === null ? compatibility.value.features : [],
    });
    await this.keepIncompatibility(turn, incompatibility);
    if (incompatibility !== null || !this.registry.isCurrent(turn)) {
      return;
    }
    const me = await this.api.me(keyOf(turn.session));
    if (!this.registry.isCurrent(turn)) {
      return;
    }
    const identity = await this.settle(turn, me);
    if (identity !== null && this.registry.isCurrent(turn)) {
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
    if (!this.registry.isCurrent(turn)) {
      return Promise.reject(
        new ServerSessionEndedException("The session the call was for ended"),
      );
    }
    return this.end(turn.orgId);
  }

  private async refresh(turn: Turn, identity: ServerIdentity): Promise<void> {
    const { session } = turn;
    if (sameIdentity(session, identity)) {
      return;
    }
    if (identity.organisationId !== turn.orgId) {
      this.logger.warn("the server now answers for another organisation");
      const dropped = await this.teardown(turn.orgId);
      if (dropped !== null) {
        this.signOutLater(dropped, "the session of another organisation");
      }
      return;
    }
    const refreshed: ServerSession = { ...session, ...identity };
    const state = this.registry.peek(turn.orgId);
    if (state !== null) {
      state.session = refreshed;
    }
    this.announceChange(turn.orgId);
    await this.keep(turn, {
      session: refreshed,
      what: "the refreshed session",
    });
  }

  private async keepIncompatibility(
    turn: Turn,
    incompatibility: ServerIncompatibility | null,
  ): Promise<void> {
    const state = this.registry.peek(turn.orgId);
    if (
      state === null ||
      this.compatibility.same(state.incompatibility, incompatibility)
    ) {
      return;
    }
    state.incompatibility = incompatibility;
    this.announceChange(turn.orgId);
    await this.keep(turn, {
      session: turn.session,
      what: "the compatibility verdict",
    });
  }

  private async keep(
    turn: Turn,
    { session, what }: { session: ServerSession; what: string },
  ): Promise<void> {
    const incompatibility =
      this.registry.peek(turn.orgId)?.incompatibility ?? null;
    const written = await this.kept.write({
      orgId: turn.orgId,
      kept: { session, incompatibility },
      current: () => this.registry.isCurrent(turn),
      onKept: null,
    });
    if (written === "unkept") {
      this.logger.warn(`the keychain did not keep ${what}`);
    }
  }

  private async end(orgId: string): Promise<never> {
    await this.teardown(orgId);
    throw new ServerSessionEndedException("The server ended the session");
  }

  public async offer(orgId: string, feature: string): Promise<FeatureOffer> {
    if (!this.features.offers(orgId, feature)) {
      await this.check(orgId);
    }
    if (this.features.offers(orgId, feature)) {
      return "offered";
    }
    return this.registry.peek(orgId)?.link === "reachable"
      ? "not-offered"
      : "unreachable";
  }

  public callInsights<Value, Refusal extends string = never>(
    call: InsightsCall<Value, Refusal>,
  ): Promise<Value> {
    return this.callOffered(call, {
      feature: INSIGHTS_FEATURE,
      port: this.api.insights,
      missing: "The server does not offer Insights",
    });
  }

  public callUpdates<Value, Refusal extends string = never>(
    call: UpdatesCall<Value, Refusal>,
  ): Promise<Value> {
    return this.callOffered(call, {
      feature: SERVER_UPDATE_FEATURE,
      port: this.api.updates,
      missing: "The server cannot be updated from the app",
    });
  }

  private callOffered<Port, Value, Refusal extends string>(
    { orgId, send, refusals }: OfferedCall<Port, Value, Refusal>,
    { feature, port, missing }: OfferedFeature<Port>,
  ): Promise<Value> {
    return this.call({
      orgId,
      send: async (session) => {
        const offer = await this.offer(orgId, feature);
        if (offer === "offered") {
          return send(port, session);
        }
        if (offer === "not-offered") {
          throw new ServerTooOldException(missing);
        }
        return { ok: false, failure: "unreachable" };
      },
      refusals,
    });
  }

  public async teardown(orgId: string): Promise<ServerSession | null> {
    await this.kept.forget(orgId);
    return this.dropped(orgId);
  }

  public async disconnect(
    orgId: string,
    keeps: () => boolean,
  ): Promise<boolean> {
    await this.registry.get(orgId);
    if (!(await this.kept.forgetUnless(orgId, keeps))) {
      return false;
    }
    const dropped = this.dropped(orgId);
    if (dropped !== null) {
      this.signOutLater(dropped, "the disconnected session");
    }
    return true;
  }

  private dropped(orgId: string): ServerSession | null {
    const dropped = this.registry.remove(orgId);
    if (dropped === null) {
      return null;
    }
    this.features.follow(orgId, null);
    this.announceChange(orgId);
    return dropped.session;
  }

  public signOutLater(session: ServerSession, what: string): void {
    this.api.signOut(keyOf(session)).catch((err: unknown) => {
      this.logger.warn(`${what} could not be signed out`, { err });
    });
  }

  private setLink(turn: Turn, link: ServerLink): void {
    const state = this.registry.peek(turn.orgId);
    if (
      state !== null &&
      this.registry.isCurrent(turn) &&
      state.link !== link
    ) {
      const firstAnswer = state.link === "unchecked" && link === "reachable";
      state.link = link;
      if (!firstAnswer) {
        this.logger.info("the link to the server changed", {
          orgId: turn.orgId,
          link,
        });
      }
      this.announceChange(turn.orgId);
    }
  }

  public announceChange(orgId: string): void {
    const state = this.registry.peek(orgId);
    this.events.publish(new ServerStateChangedEvent(orgId, state !== null));
    if (state !== null) {
      const compatible = state.incompatibility === null;
      void this.directory.refreshFor(state.session, compatible);
    }
  }

  public judge(answer: ServerCompatibility): ServerIncompatibility | null {
    const app = appCompatibility(this.config.getAppVersion());
    return this.compatibility.compare(app, answer);
  }
}
