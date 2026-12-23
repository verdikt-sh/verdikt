import { Inject, Injectable } from "@nestjs/common";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import {
  SERVER_API_PORT,
  type ServerApiPort,
  type SessionKey,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import { ServerOriginVO } from "@repo/core/modules/server/domain/server-origin/server-origin.vo";
import {
  ServerKeychainUnavailableException,
  ServerOriginTakenException,
  ServerOtherMemberException,
  ServerSessionEndedException,
  ServerTooOldException,
  ServerUnreachableException,
} from "@repo/core/modules/server/domain/server/server.exceptions";
import type {
  OrganisationHolder,
  ServerSession,
} from "@repo/core/modules/server/domain/server/server.types";
import { HolderDomainService } from "@repo/core/modules/server/domain/services/holder/holder.domain-service";
import { ServerAnswerDomainService } from "@repo/core/modules/server/domain/services/server-answer/server-answer.domain-service";
import { MemberDirectoryService } from "@repo/core/modules/server/services/member-directory/member-directory.service";
import { ServerCallsService } from "@repo/core/modules/server/services/server-calls/server-calls.service";
import { ServerConnectionsService } from "@repo/core/modules/server/services/server-connections/server-connections.service";
import { ServerFeaturesService } from "@repo/core/modules/server/services/server-features/server-features.service";
import { SessionSecretService } from "@repo/core/modules/server/services/session-secret/session-secret.service";

export interface HolderSource {
  holdersOf(orgId: string): Promise<readonly string[]>;
}

interface SessionOpening {
  key: SessionKey;
  session: ServerSession;
  mark: number;
  orgId: string;
}

const NO_HOLDERS: HolderSource = { holdersOf: () => Promise.resolve([]) };

@Injectable()
export class SessionAdoptionService {
  private source: HolderSource = NO_HOLDERS;
  private readonly opening = new KeyedQueue();

  public constructor(
    @Inject(SERVER_API_PORT) private readonly api: ServerApiPort,
    private readonly kept: SessionSecretService,
    private readonly registry: ServerConnectionsService,
    private readonly calls: ServerCallsService,
    private readonly answers: ServerAnswerDomainService,
    private readonly holders: HolderDomainService,
    private readonly directory: MemberDirectoryService,
    private readonly features: ServerFeaturesService,
    private readonly preferences: PreferenceService,
  ) {}

  public answerHoldersWith(source: HolderSource): void {
    this.source = source;
  }

  public disconnectUnlessOpened(orgId: string): Promise<boolean> {
    return this.opening.run(orgId, () =>
      this.calls.disconnect(
        orgId,
        () => this.registry.peek(orgId)?.openedInThisLaunch === true,
      ),
    );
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
    await this.opening.run(orgId, () =>
      this.opened({ key, session, mark, orgId }),
    );
    return { orgId };
  }

  private async opened({
    key,
    session,
    mark,
    orgId,
  }: SessionOpening): Promise<void> {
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
    const holder = await this.otherHolder(session, previous?.session ?? null);
    if (holder !== null) {
      await this.api.signOut(key);
      throw new ServerOtherMemberException(
        "Another member holds this organisation on this device",
        holder,
      );
    }
    const written = await this.kept.write({
      orgId,
      kept: { session, incompatibility: null },
      current: () => !this.registry.touchedSince(orgId, mark),
      onKept: () => {
        this.registry.open(orgId, session);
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
  }

  private async otherHolder(
    session: ServerSession,
    open: ServerSession | null,
  ): Promise<OrganisationHolder | null> {
    const { organisationId: orgId, memberId } = session;
    if (orgId === null || memberId === null) {
      return null;
    }
    const holder = this.holders.otherHolder({
      memberId,
      openBy: open?.memberId ?? null,
      recorded: await this.source.holdersOf(orgId),
    });
    if (holder === null) {
      return null;
    }
    return this.holders.described({
      orgId,
      holder,
      known: await this.directory.memberOf(orgId, holder),
      open,
      signingIn: session,
    });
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
