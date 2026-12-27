import { Inject, Injectable } from "@nestjs/common";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import {
  TOOL_DB,
  type ToolDb,
} from "@repo/core/modules/tool/database/tool.tables";
import type {
  FailedToolCall,
  NotedFriction,
  ToolTroubles,
} from "@repo/core/modules/tool/domain/tool-trouble/tool-trouble.types";
import { TOOL_GIVEN_JSON } from "@repo/core/modules/tool/mappers/tool-call.mapper";
import { ToolCatalogService } from "@repo/core/modules/tool/services/tool-catalog/tool-catalog.service";

export interface ToolTroublesInput {
  repoId: string;
  since: Date;
}

export interface FrictionsAsked extends ToolTroublesInput {
  limit: number;
}

export type FrictionTeller = (
  asked: FrictionsAsked,
) => Promise<NotedFriction[]>;

export const MOST_TROUBLES = 50;

@Injectable()
export class ToolTroubleService {
  private frictionsOf: FrictionTeller = () => Promise.resolve([]);

  public constructor(
    @Inject(TOOL_DB) private readonly db: ToolDb,
    private readonly catalog: ToolCatalogService,
    private readonly secrets: FlowSecretService,
  ) {}

  public tellFrictionsWith(teller: FrictionTeller): void {
    this.frictionsOf = teller;
  }

  public async troubles(input: ToolTroublesInput): Promise<ToolTroubles> {
    const limit = MOST_TROUBLES + 1;
    const [calls, frictions] = await Promise.all([
      this.failedCalls({ ...input, limit }),
      this.frictionsOf({ ...input, limit }),
    ]);
    return {
      since: input.since,
      calls: calls.slice(0, MOST_TROUBLES),
      hasMoreCalls: calls.length > MOST_TROUBLES,
      frictions: frictions.slice(0, MOST_TROUBLES).map(({ at, sentence }) => ({
        at,
        sentence: this.secrets.maskText(sentence),
      })),
      hasMoreFrictions: frictions.length > MOST_TROUBLES,
    };
  }

  private async failedCalls({
    repoId,
    since,
    limit,
  }: FrictionsAsked): Promise<FailedToolCall[]> {
    const rows = await this.db
      .selectFrom("tool_call")
      .select([
        "tool",
        "caller",
        "arguments",
        "ending",
        "exit_code",
        "failure",
        "created_at",
      ])
      .where(
        "root",
        "=",
        await this.catalog.rootOf({ repoId, level: "project" }),
      )
      .where("status", "=", "failed")
      .where("created_at", ">=", since)
      .orderBy("created_at", "desc")
      .orderBy("id", "desc")
      .limit(limit)
      .execute();
    return rows.map((row) => ({
      tool: row.tool,
      at: row.created_at,
      caller: row.caller,
      given: TOOL_GIVEN_JSON.parse(row.arguments),
      ending: row.ending,
      exitCode: row.exit_code,
      failure: row.failure,
    }));
  }
}
