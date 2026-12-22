import { Query } from "@nestjs/cqrs";
import type { SignInFlowInput } from "@repo/core/modules/flow/flow.service";

export class GetFlowSignInQuery extends Query<boolean> {
  public constructor(public readonly props: SignInFlowInput) {
    super();
  }
}
