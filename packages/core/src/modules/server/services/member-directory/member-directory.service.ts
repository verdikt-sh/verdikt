import { Inject, Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  SERVER_API_PORT,
  type ServerApiPort,
  type SessionKey,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  MEMBER_DIRECTORY_REPOSITORY,
  type MemberDirectoryRepositoryPort,
} from "@repo/core/modules/server/database/member-directory/member-directory.repository.port";
import { MemberDirectoryChangedEvent } from "@repo/core/modules/server/domain/member-directory/member-directory-changed.event";
import { MemberDirectoryAggregate } from "@repo/core/modules/server/domain/member-directory/member-directory.aggregate";
import type {
  KnownMember,
  NamedMember,
  SessionMember,
} from "@repo/core/modules/server/domain/member-directory/member-directory.types";
import type {
  ServerMembership,
  ServerSession,
} from "@repo/core/modules/server/domain/server/server.types";

export interface DirectoryAccess {
  orgId: string;
  key: SessionKey;
  self: SessionMember | null;
}

type Refresh = "failed" | "same" | "changed";

@Injectable()
export class MemberDirectoryService {
  readonly #refreshed = new Set<string>();
  readonly #refreshing = new Map<string, Promise<Refresh>>();
  readonly #asked = new Map<string, Set<string>>();
  readonly #numbers = new Map<string, number>();

  public constructor(
    @Inject(MEMBER_DIRECTORY_REPOSITORY)
    private readonly directories: MemberDirectoryRepositoryPort,
    @Inject(SERVER_API_PORT) private readonly api: ServerApiPort,
    private readonly clock: ClockService,
    private readonly logger: LoggingService,
    private readonly events: EventBus,
  ) {}

  public async names(
    membership: ServerMembership | null,
  ): Promise<ReadonlyMap<string, string>> {
    return membership === null
      ? new Map()
      : (await this.load(membership.organisationId)).names;
  }

  public async members(
    membership: ServerMembership | null,
  ): Promise<readonly NamedMember[]> {
    return membership === null
      ? []
      : (await this.load(membership.organisationId)).members;
  }

  public async memberOf(
    orgId: string,
    memberId: string,
  ): Promise<KnownMember | null> {
    return (await this.load(orgId)).memberOf(memberId);
  }

  public async refreshFor(
    session: ServerSession | null,
    compatible: boolean,
  ): Promise<void> {
    const access = this.accessOf(session, compatible);
    if (access !== null && !this.#refreshed.has(access.orgId)) {
      await this.refresh(access);
    }
  }

  public async reread(access: DirectoryAccess): Promise<void> {
    await this.refreshFromNow(access);
  }

  public async follow(
    session: ServerSession | null,
    number: number | null,
  ): Promise<void> {
    const access = this.accessOf(session, true);
    if (access === null || number === null) {
      return;
    }
    const seen = this.#numbers.get(access.orgId);
    if (seen === number) {
      return;
    }
    this.#numbers.set(access.orgId, number);
    if (seen === undefined && this.#refreshed.has(access.orgId)) {
      return;
    }
    const refreshed =
      seen === undefined
        ? await this.refresh(access)
        : await this.refreshFromNow(access);
    if (refreshed === "failed") {
      this.#numbers.delete(access.orgId);
    }
  }

  public accessOf(
    session: ServerSession | null,
    compatible: boolean,
  ): DirectoryAccess | null {
    const orgId = session?.organisationId ?? null;
    if (session === null || orgId === null || !compatible) {
      return null;
    }
    const { origin, token, memberId, email } = session;
    return {
      orgId,
      key: { origin, token },
      self: memberId === null ? null : { id: memberId, email },
    };
  }

  public async learn(
    access: DirectoryAccess | null,
    owners: ReadonlySet<string>,
  ): Promise<void> {
    if (access === null) {
      return;
    }
    const asked = this.askedIn(access.orgId);
    const unknown = (await this.unnamed(access.orgId, [...owners])).filter(
      (owner) => !asked.has(owner),
    );
    if (unknown.length === 0) {
      return;
    }
    for (const owner of unknown) {
      asked.add(owner);
    }
    await this.#refreshing.get(access.orgId);
    if ((await this.unnamed(access.orgId, unknown)).length === 0) {
      return;
    }
    if ((await this.refresh(access)) === "failed") {
      for (const owner of unknown) {
        asked.delete(owner);
      }
    }
  }

  private async unnamed(
    orgId: string,
    owners: readonly string[],
  ): Promise<string[]> {
    const directory = await this.load(orgId);
    return owners.filter((owner) => !directory.knows(owner));
  }

  private async refreshFromNow(access: DirectoryAccess): Promise<Refresh> {
    await this.#refreshing.get(access.orgId);
    return this.refresh(access);
  }

  private refresh(access: DirectoryAccess): Promise<Refresh> {
    const running = this.#refreshing.get(access.orgId);
    if (running !== undefined) {
      return running;
    }
    const refreshing = this.fetchAndSave(access).finally(() => {
      this.#refreshing.delete(access.orgId);
    });
    this.#refreshing.set(access.orgId, refreshing);
    return refreshing;
  }

  private async fetchAndSave({
    orgId,
    key,
    self,
  }: DirectoryAccess): Promise<Refresh> {
    try {
      const answer = await this.api.listMemberDirectory(key);
      if (!answer.ok) {
        this.logger.info("the server did not give the member directory", {
          failure: answer.failure,
        });
        return "failed";
      }
      const directory = await this.load(orgId);
      const changed = directory.refreshed(answer.value, this.clock.now());
      if (self !== null) {
        directory.rememberEmail(self);
      }
      await this.directories.save(directory);
      this.#refreshed.add(orgId);
      if (changed) {
        this.events.publish(new MemberDirectoryChangedEvent(orgId));
      }
      return changed ? "changed" : "same";
    } catch (error) {
      this.logger.warn("the member directory could not be refreshed", {
        err: error,
      });
      return "failed";
    }
  }

  private async load(orgId: string): Promise<MemberDirectoryAggregate> {
    return (
      (await this.directories.getById(orgId)) ??
      MemberDirectoryAggregate.empty(orgId, this.clock.now())
    );
  }

  private askedIn(orgId: string): Set<string> {
    const asked = this.#asked.get(orgId) ?? new Set<string>();
    this.#asked.set(orgId, asked);
    return asked;
  }
}
