import { Inject, Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  COST_EXCHANGE_REPOSITORY,
  type CostExchangeRepositoryPort,
} from "@repo/core/modules/cost/database/cost-exchange/cost-exchange.repository.port";
import type { CostReportSpace } from "@repo/core/modules/cost/domain/cost-report/cost-report.types";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { ServerService } from "@repo/core/modules/server/server.service";

export interface CostReader {
  personal: boolean;
  attached: ReadonlySet<string>;
  spaces: ReadonlyMap<string, string>;
  everyone: ReadonlySet<string>;
}

@Injectable()
export class CostReaderService {
  public constructor(
    private readonly preferences: PreferenceService,
    private readonly clock: ClockService,
    @Inject(COST_EXCHANGE_REPOSITORY)
    private readonly exchanges: CostExchangeRepositoryPort,
    private readonly server: ServerService,
  ) {}

  public async of(space: CostReportSpace): Promise<CostReader> {
    const reader = await this.everywhere();
    const { attached, spaces } = reader;
    if (space.kind === "mine") {
      return {
        personal: true,
        attached,
        spaces: new Map(),
        everyone: new Set(),
      };
    }
    return {
      personal: false,
      attached,
      spaces: new Map([...spaces].filter(([orgId]) => orgId === space.orgId)),
      everyone: new Set(
        [...(await this.readForEveryone())].filter(
          (orgId) => orgId === space.orgId,
        ),
      ),
    };
  }

  public async ofTask(): Promise<CostReader> {
    return {
      ...(await this.everywhere()),
      everyone: await this.readForEveryone(),
    };
  }

  private async everywhere(): Promise<CostReader> {
    const attached = await this.preferences.attachedOrganisations();
    const spaces = new Map<string, string>();
    for (const orgId of attached) {
      const me = await this.preferences.writeIdentity(this.clock.now(), orgId);
      spaces.set(orgId, me.owner);
    }
    return { personal: true, attached, spaces, everyone: new Set() };
  }

  private async readForEveryone(): Promise<Set<string>> {
    const [connections, exchanges] = await Promise.all([
      this.server.connections(),
      this.exchanges.findAll(),
    ]);
    const given = new Set(
      exchanges.flatMap(({ orgId, who }) => (who === "everyone" ? orgId : [])),
    );
    return new Set(
      connections.flatMap(({ orgId, session: { role } }) =>
        given.has(orgId) && (role === "owner" || role === "admin") ? orgId : [],
      ),
    );
  }
}
