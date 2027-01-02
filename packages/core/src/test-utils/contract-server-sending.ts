import { implement, type Router } from "@orpc/server";
import {
  notCalled,
  type StubContext,
} from "@repo/core/test-utils/contract-server-answers";
import { sendingContract } from "@repo/server-contract/sending.contract";

export function sendingRouter(): Router<typeof sendingContract, StubContext> {
  const os = implement(sendingContract).$context<StubContext>();
  return {
    rules: os.rules.handler(notCalled),
    setRule: os.setRule.handler(notCalled),
    report: os.report.handler(notCalled),
    coverage: os.coverage.handler(notCalled),
  };
}
