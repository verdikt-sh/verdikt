import { implement, type Router } from "@orpc/server";
import type { ServerApiPort } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import type { SendReport } from "@repo/core/modules/server/domain/server/server-sending.types";
import {
  keyOf,
  refusedOr,
  type StubContext,
  valueOf,
} from "@repo/core/test-utils/contract-server-answers";
import { SEND_KINDS } from "@repo/server-contract/send-rule";
import {
  sendingContract,
  type SendReportInput,
} from "@repo/server-contract/sending.contract";

function knownReportsOf({ sends }: SendReportInput): SendReport[] {
  return sends.flatMap((told) => {
    const kind = SEND_KINDS.find((known) => known === told.kind) ?? null;
    return kind === null ? [] : [{ kind, sends: told.sends }];
  });
}

export function sendingRouterOf({
  sending,
}: ServerApiPort): Router<typeof sendingContract, StubContext> {
  const os = implement(sendingContract).$context<StubContext>();
  return {
    rules: os.rules.handler(async ({ context }) =>
      valueOf(await sending.rules(keyOf(context))),
    ),
    setRule: os.setRule.handler(async ({ context, input, errors }) =>
      refusedOr(await sending.setRule(keyOf(context), input), {
        forbidden: errors["AUTH.FORBIDDEN"],
        "rule-changed": errors["SENDING.RULE_CHANGED"],
        "rule-refused": errors["SENDING.RULE_REFUSED"],
      }),
    ),
    report: os.report.handler(async ({ context, input }) => {
      valueOf(await sending.report(keyOf(context), knownReportsOf(input)));
      return {};
    }),
    coverage: os.coverage.handler(async ({ context, errors }) => ({
      members: refusedOr(await sending.coverage(keyOf(context)), {
        forbidden: errors["AUTH.FORBIDDEN"],
      }),
    })),
  };
}
