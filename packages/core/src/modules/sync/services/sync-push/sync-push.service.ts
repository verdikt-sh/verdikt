import { createHash } from "node:crypto";

import { Inject, Injectable } from "@nestjs/common";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type { SyncMutation } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  SYNC_ORGANISATION_REPOSITORY,
  type SyncOrganisationRepositoryPort,
} from "@repo/core/modules/sync/database/sync-organisation/sync-organisation.repository.port";
import type { SyncOrganisationAggregate } from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.aggregate";
import type { SyncNumberedWrite } from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.types";
import {
  type AnsweredPush,
  pairedAnswers,
  type Pushed,
  type PushInput,
} from "@repo/core/modules/sync/services/sync-engine/sync-engine.types";
import { SyncRefusalService } from "@repo/core/modules/sync/services/sync-refusal/sync-refusal.service";
import { SyncRunnersService } from "@repo/core/modules/sync/services/sync-runners/sync-runners.service";
import { SyncSessionService } from "@repo/core/modules/sync/services/sync-session/sync-session.service";

function numberedWrite({ id, name, args }: SyncMutation): SyncNumberedWrite {
  const write = createHash("sha256")
    .update(JSON.stringify([name, args]))
    .digest("base64url");
  return { id, write };
}

@Injectable()
export class SyncPushService {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly sync: SyncSessionService,
    @Inject(SYNC_ORGANISATION_REPOSITORY)
    private readonly organisations: SyncOrganisationRepositoryPort,
    private readonly runners: SyncRunnersService,
    private readonly refusals: SyncRefusalService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "sync" });
  }

  public async push(
    organisation: SyncOrganisationAggregate,
    { name, rows, realign = true }: PushInput,
  ): Promise<Pushed | null> {
    const mutations: SyncMutation[] = rows.map((args, index) => ({
      id: organisation.lastMutationId + 1 + index,
      name,
      args,
    }));
    const batch = { clientId: organisation.clientId, mutations };
    if (organisation.sending(mutations.map(numberedWrite))) {
      await this.organisations.save(organisation);
    }
    const answer = await this.sync.push({
      identity: { orgId: organisation.orgId, owner: organisation.owner },
      batch,
    });
    if (answer.ok) {
      const { value } = answer;
      const paired = pairedAnswers({ mutations, value });
      if (!paired.ok) {
        this.logger.warn(
          "the server did not answer every change, so the sync engine waits for the next trigger",
          { mutation: paired.unanswered },
        );
        return null;
      }
      const { answered } = paired;
      const pushed: Pushed = {
        lastMutationId: value.lastMutationId,
        outcomes: answered.map(({ outcome }) => outcome),
        applied: value.results.some(({ outcome }) => outcome === "applied"),
        reached: value.reached,
      };
      return this.pushDoubted(organisation, { batch, rows, answered, pushed });
    }
    if (answer.failure === "out-of-order" && realign) {
      organisation.realign(answer.lastMutationId);
      await this.organisations.save(organisation);
      return this.push(organisation, { name, rows, realign: false });
    }
    if (answer.failure === "busy") {
      this.runners.refused(organisation.orgId, answer.retryAfterMs);
    }
    this.logger.info("the sync engine waits for the next trigger", {
      failure: answer.failure,
    });
    return null;
  }

  private async pushDoubted(
    organisation: SyncOrganisationAggregate,
    { batch, rows, answered, pushed }: AnsweredPush,
  ): Promise<Pushed | null> {
    const doubted = batch.mutations.map(
      (mutation, index) =>
        pushed.outcomes[index] !== "applied" &&
        organisation.doubts(numberedWrite(mutation)),
    );
    this.refusals.answered(
      organisation.orgId,
      answered.filter((_mutation, index) => doubted[index] !== true),
    );
    organisation.realign(pushed.lastMutationId);
    const name = batch.mutations[0]?.name;
    if (name === undefined || !doubted.includes(true)) {
      return pushed;
    }
    await this.organisations.save(organisation);
    const again = await this.push(organisation, {
      name,
      rows: rows.filter((_row, index) => doubted[index] === true),
    });
    if (again === null) {
      return null;
    }
    const outcomes = [...again.outcomes];
    return {
      ...again,
      outcomes: pushed.outcomes.map((outcome, index) =>
        doubted[index] === true ? (outcomes.shift() ?? outcome) : outcome,
      ),
      applied: pushed.applied || again.applied,
    };
  }
}
