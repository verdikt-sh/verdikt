import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { answerOf } from "@repo/core/modules/server/adapters/server-api/http-server-answer.mapper";
import { APPEND_SKILL_USES_REFUSALS } from "@repo/core/modules/server/adapters/server-api/http-server-api.constants";
import type {
  ServerSkillUsesPort,
  SessionKey,
  SharedSkillUse,
  SkillUsesAnswer,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import type {
  HttpOutcome,
  ServerHttpClient,
} from "@repo/core/modules/server/adapters/server-api/server-http.client";
import {
  flowStepStartsByFit,
  skillUsesByFit,
} from "@repo/core/modules/server/adapters/server-api/server-skill-use.mapper";
import type { SharedFlowStepStart } from "@repo/server-contract/shared-flow-step-start";
import { z } from "zod";

const storedSchema = z.object({ stored: z.number().int().min(0) });

export class HttpServerSkillUsesClient implements ServerSkillUsesPort {
  public constructor(
    private readonly http: ServerHttpClient,
    private readonly logger: Pick<LoggerPort, "warn">,
  ) {}

  public async append(
    key: SessionKey,
    uses: readonly SharedSkillUse[],
  ): Promise<SkillUsesAnswer> {
    const { fit, unfit } = skillUsesByFit(uses);
    if (fit.length === 0) {
      return { ok: true, value: { stored: 0, unfit } };
    }
    const outcome = await this.http.call({
      key,
      send: (client, options) =>
        client.skillUses.append({ uses: [...fit] }, options),
      schemaOf: () => storedSchema,
    });
    return this.answer({ procedure: "skillUses.append", outcome, unfit });
  }

  public async appendFlowStepStarts(
    key: SessionKey,
    starts: readonly SharedFlowStepStart[],
  ): Promise<SkillUsesAnswer> {
    const { fit, unfit } = flowStepStartsByFit(starts);
    if (fit.length === 0) {
      return { ok: true, value: { stored: 0, unfit } };
    }
    const outcome = await this.http.call({
      key,
      send: (client, options) =>
        client.flowStepStarts.append({ starts: [...fit] }, options),
      schemaOf: () => storedSchema,
    });
    return this.answer({ procedure: "flowStepStarts.append", outcome, unfit });
  }

  private answer({
    procedure,
    outcome,
    unfit,
  }: {
    procedure: string;
    outcome: HttpOutcome<{ stored: number }>;
    unfit: string[];
  }): SkillUsesAnswer {
    return answerOf(
      {
        procedure,
        outcome,
        refusals: APPEND_SKILL_USES_REFUSALS,
        toValue: ({ stored }) => ({ stored, unfit }),
      },
      this.logger,
    );
  }
}
