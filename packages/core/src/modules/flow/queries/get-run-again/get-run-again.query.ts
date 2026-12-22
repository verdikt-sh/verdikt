import { Query } from "@nestjs/cqrs";
import type {
  RunAgainTarget,
  RunAgainView,
} from "@repo/core/modules/flow/services/flow-run-again/flow-run-again.types";

export type GetRunAgainProps = RunAgainTarget;

export type GetRunAgainResult = RunAgainView;

export class GetRunAgainQuery extends Query<GetRunAgainResult> {
  public constructor(public readonly props: GetRunAgainProps) {
    super();
  }
}
