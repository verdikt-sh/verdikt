import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { answerOf } from "@repo/core/modules/server/adapters/server-api/http-server-answer.mapper";
import {
  FORBIDDEN_REFUSALS,
  SET_SEND_RULE_REFUSALS,
} from "@repo/core/modules/server/adapters/server-api/http-server-api.constants";
import type { ServerHttpClient } from "@repo/core/modules/server/adapters/server-api/server-http.client";
import type { ForbiddenRefusal } from "@repo/core/modules/server/domain/server/server-answer.types";
import type {
  MemberSendCoverage,
  SendReport,
  SendRuleChange,
  SendRuleSet,
  ServerSendingPort,
  ServerSendRules,
  SetSendRuleRefusal,
} from "@repo/core/modules/server/domain/server/server-sending.types";
import type {
  ServerAnswer,
  SessionKey,
} from "@repo/core/modules/server/domain/server/server.types";
import { z } from "zod";

const revisionSchema = z.number().int().min(0);

const rulesSchema = z.object({
  rules: z.array(
    z.object({
      kind: z.string(),
      rule: z.enum(["required", "choice", "never"]).catch("choice"),
    }),
  ),
  full: z.array(z.string()),
  revision: revisionSchema,
});

const coverageSchema = z.object({
  members: z.array(
    z.object({
      memberId: z.string(),
      name: z.string().nullable(),
      kinds: z.array(
        z.object({
          kind: z.string(),
          coverage: z
            .enum(["sends", "does-not", "not-known"])
            .catch("not-known"),
        }),
      ),
    }),
  ),
});

export class HttpServerSendingClient implements ServerSendingPort {
  public constructor(
    private readonly http: ServerHttpClient,
    private readonly logger: Pick<LoggerPort, "warn">,
  ) {}

  public async rules(key: SessionKey): Promise<ServerAnswer<ServerSendRules>> {
    const outcome = await this.http.call({
      key,
      send: (client, options) => client.sending.rules(undefined, options),
      schemaOf: () => rulesSchema,
    });
    return answerOf(
      {
        procedure: "sending.rules",
        outcome,
        refusals: [],
        toValue: (rules) => rules,
      },
      this.logger,
    );
  }

  public async setRule(
    key: SessionKey,
    { kind, rule, revision }: SendRuleChange,
  ): Promise<ServerAnswer<SendRuleSet, SetSendRuleRefusal>> {
    const outcome = await this.http.call({
      key,
      send: (client, options) =>
        client.sending.setRule({ kind, rule, revision }, options),
      schemaOf: () => z.object({ revision: revisionSchema }),
    });
    return answerOf(
      {
        procedure: "sending.setRule",
        outcome,
        refusals: SET_SEND_RULE_REFUSALS,
        toValue: (set) => set,
      },
      this.logger,
    );
  }

  public async report(
    key: SessionKey,
    sends: readonly SendReport[],
  ): Promise<ServerAnswer<null>> {
    const outcome = await this.http.call({
      key,
      send: (client, options) =>
        client.sending.report({ sends: [...sends] }, options),
      schemaOf: () => z.object({}),
    });
    return answerOf(
      {
        procedure: "sending.report",
        outcome,
        refusals: [],
        toValue: () => null,
      },
      this.logger,
    );
  }

  public async coverage(
    key: SessionKey,
  ): Promise<ServerAnswer<MemberSendCoverage[], ForbiddenRefusal>> {
    const outcome = await this.http.call({
      key,
      send: (client, options) => client.sending.coverage(undefined, options),
      schemaOf: () => coverageSchema,
    });
    return answerOf(
      {
        procedure: "sending.coverage",
        outcome,
        refusals: FORBIDDEN_REFUSALS,
        toValue: ({ members }) => members,
      },
      this.logger,
    );
  }
}
