import { ValueObject } from "@repo/core/libs/ddd/value-object.base";
import type { RunStatus } from "@repo/core/modules/flow/domain/flow/flow.types";

export interface RunFinish {
  status: RunStatus;
  at: Date;
}

export interface PendingEndsProps {
  failed: number | null;
  held: number | null;
  finished: RunFinish | null;
  takenBack: readonly number[];
}

export class PendingEndsVO extends ValueObject<PendingEndsProps> {
  public static none(): PendingEndsVO {
    return new PendingEndsVO({
      failed: null,
      held: null,
      finished: null,
      takenBack: [],
    });
  }

  public get failed(): number | null {
    return this.props.failed;
  }

  public get held(): number | null {
    return this.props.held;
  }

  public get finished(): RunFinish | null {
    return this.props.finished;
  }

  public get takenBack(): readonly number[] {
    return this.props.takenBack;
  }

  public stepEnded(seq: number, status: RunStatus): PendingEndsVO {
    return status === "failed" && this.props.failed === null
      ? new PendingEndsVO({ ...this.props, failed: seq })
      : this;
  }

  public stepHeld(seq: number): PendingEndsVO {
    return new PendingEndsVO({ ...this.props, held: seq });
  }

  public runFinished(finish: RunFinish): PendingEndsVO {
    return new PendingEndsVO({ ...this.props, finished: finish });
  }

  public without(seq: number): PendingEndsVO {
    return new PendingEndsVO({
      ...this.props,
      takenBack: [...this.props.takenBack, seq],
    });
  }

  protected validate(): void {
    return undefined;
  }
}
