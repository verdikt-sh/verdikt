import { Inject, Injectable } from "@nestjs/common";
import {
  AUTOMATION_REPOSITORY,
  type AutomationRepositoryPort,
} from "@repo/core/modules/automation/database/automation/automation.repository.port";
import {
  AutomationAggregate,
  isSameRepo,
} from "@repo/core/modules/automation/domain/automation/automation.aggregate";
import type {
  AutomationCopy,
  AutomationOwner,
} from "@repo/core/modules/automation/domain/automation/automation.types";
import { AutomationMapper } from "@repo/core/modules/automation/mappers/automation.mapper";
import { AutomationRecheckService } from "@repo/core/modules/automation/services/automation-recheck/automation-recheck.service";
import { AutomationTurnService } from "@repo/core/modules/automation/services/automation-turn/automation-turn.service";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";

export interface ReceivedAutomations {
  orgId: string;
  rows: readonly Readonly<Record<string, unknown>>[];
}

@Injectable()
export class AutomationCopyService {
  readonly #mapper = new AutomationMapper();
  readonly #logger: LoggerPort;

  public constructor(
    @Inject(AUTOMATION_REPOSITORY)
    private readonly automations: AutomationRepositoryPort,
    private readonly turns: AutomationTurnService,
    private readonly rechecks: AutomationRecheckService,
    private readonly flowSecrets: FlowSecretService,
    private readonly preferences: PreferenceService,
    private readonly repos: RepoService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.#logger = logging.child({ context: "automation" });
  }

  public async receive({ orgId, rows }: ReceivedAutomations): Promise<void> {
    if (rows.length === 0) {
      return;
    }
    const { owner: deviceId } = await this.preferences.localIdentity(
      this.clock.now(),
    );
    const repos = await this.repos.idsByRemote();
    for (const row of rows) {
      const copy = this.#mapper.toCopy({ orgId, deviceId, row });
      if (copy === null) {
        this.#logger.warn(
          "an automation the server keeps could not be read, it is skipped",
          { automationId: typeof row.id === "string" ? row.id : null },
        );
        continue;
      }
      await this.receiveOne(copy, repos);
    }
  }

  public async leaveOrganisation(
    orgId: string,
    personal: AutomationOwner,
  ): Promise<void> {
    for (const { id } of await this.automations.findOfOrganisation(orgId)) {
      await this.turns.change(id, (automation) => {
        automation.leave(personal, this.clock.now());
        return true;
      });
    }
    await this.automations.forgetWaiting(orgId);
  }

  private async receiveOne(
    copy: AutomationCopy,
    repos: ReadonlyMap<string, string>,
  ): Promise<void> {
    const received = await this.turns.receive(copy.id, async (local) => {
      const at = this.clock.now();
      if (local === null) {
        return copy.deletedAt === null
          ? AutomationAggregate.receive(copy, {
              repoId: this.repoIdOf(copy, { local, repos }),
              at,
            })
          : null;
      }
      if (
        !local.isOf(copy) ||
        local.isSameAs(copy) ||
        (await this.automations.isWaiting(copy.id))
      ) {
        return null;
      }
      await this.keepSecrets(local, copy);
      const isGone = local.received(copy, {
        repoId: this.repoIdOf(copy, { local, repos }),
        at,
      });
      if (isGone) {
        await this.turns.setHeldAside(copy.id, at);
      }
      return local;
    });
    if (received !== null && received.runsHere && !received.isDeleted()) {
      void this.rechecks.recheckOne(copy.id);
    }
  }

  private repoIdOf(
    { repo }: AutomationCopy,
    {
      local,
      repos,
    }: {
      local: AutomationAggregate | null;
      repos: ReadonlyMap<string, string>;
    },
  ): string | null {
    const here =
      local !== null && isSameRepo(local.repo, repo) ? local.repo.id : null;
    return (
      here ?? (repo.remote === null ? null : (repos.get(repo.remote) ?? null))
    );
  }

  private async keepSecrets(
    local: AutomationAggregate,
    copy: AutomationCopy,
  ): Promise<void> {
    try {
      const kept = await this.flowSecrets.keptInputs(local.id);
      if (kept.state === "unreadable") {
        return;
      }
      const isKept =
        copy.deletedAt === null && local.answersAs(copy)
          ? ([name]: [string, string]) => copy.inputs.secrets.includes(name)
          : () => false;
      const wanted = Object.entries({
        ...local.inputs.values,
        ...kept.values,
      }).filter(isKept);
      const names = Object.keys(kept.values);
      if (
        wanted.length === names.length &&
        wanted.every(([name]) => names.includes(name))
      ) {
        return;
      }
      if (wanted.length === 0) {
        await this.flowSecrets.forgetKeptInputs(local.id);
        return;
      }
      await this.flowSecrets.keepInputs(local.id, Object.fromEntries(wanted));
    } catch (error) {
      this.#logger.warn(
        "the secret inputs of an automation changed elsewhere could not be forgotten",
        { err: error, automationId: local.id },
      );
    }
  }
}
