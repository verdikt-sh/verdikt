import { Query } from "@nestjs/cqrs";
import type { DocumentKind } from "@repo/server-contract/document-path";

import type { PullChangesResponseDto } from "~/sync/queries/pull-changes/pull-changes.response.dto";

export interface PullChangesProps {
  memberId: string;
  after: number;
  limit: number;
  kinds: readonly DocumentKind[];
}

export class PullChangesQuery extends Query<PullChangesResponseDto> {
  public constructor(public readonly props: PullChangesProps) {
    super();
  }
}
