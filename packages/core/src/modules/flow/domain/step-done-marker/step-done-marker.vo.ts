import { ValueObject } from "@repo/core/libs/ddd/value-object.base";
import { STEP_DONE_MARKER } from "@repo/core/modules/flow/domain/flow/flow.catalog";

export interface StepDoneMarkerProps {
  message: string | null;
}

const FENCE = /^\s*(```|~~~)/u;

export class StepDoneMarkerVO extends ValueObject<StepDoneMarkerProps> {
  public isSignalled(): boolean {
    const { message } = this.props;
    if (message === null) {
      return false;
    }
    let fenced = false;
    let last: { line: string; fenced: boolean } | null = null;
    for (const line of message.split(/\r?\n/u)) {
      if (FENCE.test(line)) {
        fenced = !fenced;
        last = { line, fenced: true };
      } else if (line.trim() !== "") {
        last = { line, fenced };
      }
    }
    return (
      last !== null && !last.fenced && last.line.trim() === STEP_DONE_MARKER
    );
  }

  protected validate(): void {
    return undefined;
  }
}
