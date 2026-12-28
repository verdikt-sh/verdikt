import { randomUUIDv7 } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

import { Inject, Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { DatabaseService } from "@repo/core/modules/database/database.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

import {
  ACCOUNT_REPOSITORY,
  type AccountRepositoryPort,
} from "~/accounts/database/account.repository.port";
import { LinkTokenVO } from "~/accounts/domain/link/link-token.vo";
import { LinkAggregate } from "~/accounts/domain/link/link.aggregate";
import { type IssuedLink, LinkUrl } from "~/accounts/link-url";

export type FirstAdminState = "awaited" | "claimed";

export type FirstAdminReissue =
  | { issued: IssuedLink; refusal: null }
  | { issued: null; refusal: string };

const REFUSALS = {
  migrating:
    "The database has migrations to apply. Start the server, wait until GET /ready answers 200, then run this command again.",
  claimed:
    "This server already has an owner, so it issues no first admin link. An admin of the organization can invite you instead.",
  raced:
    "Another server issued a first admin link at the same moment. Run this command again.",
} as const;

const REISSUE_COMMAND =
  "docker compose exec server node dist/cli.js first-admin-link";

const STATE_TIMEOUT_MS = 2000;

@Injectable()
export class FirstAdminService {
  public constructor(
    @Inject(ACCOUNT_REPOSITORY)
    private readonly accounts: AccountRepositoryPort,
    private readonly config: CoreConfigService,
    private readonly database: DatabaseService,
    private readonly clock: ClockService,
    private readonly logger: LoggingService,
  ) {}

  public async ensureLink(): Promise<void> {
    if (await this.accounts.ownerExists()) {
      return;
    }
    const at = this.clock.now();
    const open = await this.accounts.findOpenFirstAdminLink();
    if (open?.stateAt(at) === "valid") {
      this.logger.info(
        `A first admin link is waiting in an earlier log line, valid until ${open.expiresAt.toISOString()}. To issue a new one, run: ${REISSUE_COMMAND}`,
      );
      return;
    }
    const issued = await this.issue(at);
    if (issued === null) {
      this.logger.info("Another server issued the first admin link");
      return;
    }
    this.logger.info(
      `Open this link to create the first admin account. It works once, until ${issued.expiresAt.toISOString()}: ${issued.url}`,
    );
  }

  public async reissue(): Promise<FirstAdminReissue> {
    if ((await this.database.pendingMigrations()).length > 0) {
      return { issued: null, refusal: REFUSALS.migrating };
    }
    if (await this.accounts.ownerExists()) {
      return { issued: null, refusal: REFUSALS.claimed };
    }
    const issued = await this.issue(this.clock.now());
    if (issued === null) {
      return { issued: null, refusal: REFUSALS.raced };
    }
    this.logger.info(
      `A new first admin link was issued, valid until ${issued.expiresAt.toISOString()}; the earlier one no longer works`,
    );
    return { issued, refusal: null };
  }

  private async issue(at: Date): Promise<IssuedLink | null> {
    const token = LinkTokenVO.mint();
    const link = LinkAggregate.issue({
      id: randomUUIDv7(),
      kind: "first-admin",
      token,
      email: null,
      memberId: null,
      createdBy: null,
      at,
    });
    if (!(await this.accounts.replaceFirstAdminLink(link))) {
      return null;
    }
    return new LinkUrl(this.config.getPublicUrl()).issued(link, token);
  }

  public async state(): Promise<FirstAdminState | null> {
    if (!this.database.isMigrated()) {
      return null;
    }
    const abort = new AbortController();
    const timeout = delay(STATE_TIMEOUT_MS, null, {
      signal: abort.signal,
      ref: false,
    }).catch(() => null);
    try {
      return await Promise.race([
        this.accounts
          .ownerExists()
          .then((exists): FirstAdminState => (exists ? "claimed" : "awaited")),
        timeout,
      ]);
    } catch {
      return null;
    } finally {
      abort.abort();
    }
  }
}
