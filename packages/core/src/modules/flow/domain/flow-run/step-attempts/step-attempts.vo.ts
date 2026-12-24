import { ValueObject } from "@repo/core/libs/ddd/value-object.base";
import type { SessionExitInput } from "@repo/core/modules/flow/domain/flow-run/flow-run.types";
import type {
  EarlierAttempt,
  StepRunProps,
} from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.types";

export interface StepAttemptsProps extends EarlierAttempt {
  earlier: readonly EarlierAttempt[];
}

export class StepAttemptsVO extends ValueObject<StepAttemptsProps> {
  public firstStartedAt(): Date {
    return this.props.earlier[0]?.startedAt ?? this.props.startedAt;
  }

  public plays(sessionId: string): boolean {
    return this.sessionIds().includes(sessionId);
  }

  public sessionIds(): string[] {
    return [...this.props.earlier, this.props].flatMap((attempt) =>
      attempt.sessionId === null ? [] : [attempt.sessionId],
    );
  }

  public exited({
    sessionId,
    exit,
  }: Omit<SessionExitInput, "at">): Pick<StepRunProps, "exit" | "earlier"> {
    return {
      exit: this.props.sessionId === sessionId ? exit : this.props.exit,
      earlier: this.props.earlier.map((attempt) =>
        attempt.sessionId === sessionId ? { ...attempt, exit } : attempt,
      ),
    };
  }

  public next(
    at: Date,
  ): Pick<StepRunProps, "attempt" | "earlier" | "exit" | "startedAt"> {
    const { attempt, sessionId, status, failure, exit, startedAt, endedAt } =
      this.props;
    return {
      attempt: attempt + 1,
      earlier: [
        ...this.props.earlier,
        { attempt, sessionId, status, failure, exit, startedAt, endedAt },
      ],
      exit: null,
      startedAt: at,
    };
  }

  public mergeToken(reopened: number): string | null {
    const { attempt } = this.props;
    return attempt === 0 && reopened === 0
      ? null
      : `${String(attempt)}-${String(reopened)}`;
  }

  protected validate(): void {}
}
