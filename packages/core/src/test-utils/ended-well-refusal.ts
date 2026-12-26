import { FlowStepEndedWellException } from "@repo/core/modules/flow/domain/flow-run/flow-run.exceptions";

export function nullWhenEndedWell(error: unknown): null {
  if (error instanceof FlowStepEndedWellException) {
    return null;
  }
  throw error;
}
