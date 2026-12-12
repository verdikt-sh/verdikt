import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { readsChange } from "@repo/server-contract/document-path";

import { AccountsService } from "~/accounts/accounts.service";
import { SyncRepository } from "~/sync/database/sync.repository";
import { PullChangesQuery } from "~/sync/queries/pull-changes/pull-changes.query";
import type { PullChangesResponseDto } from "~/sync/queries/pull-changes/pull-changes.response.dto";

@QueryHandler(PullChangesQuery)
@Injectable()
export class PullChangesQueryHandler implements IQueryHandler<PullChangesQuery> {
  public constructor(
    private readonly sync: SyncRepository,
    private readonly accounts: AccountsService,
  ) {}

  public async execute({
    props: { kinds, ...window },
  }: PullChangesQuery): Promise<PullChangesResponseDto> {
    const page = await this.sync.changesAfter({
      ...window,
      organizationId: this.accounts.organizationId(),
    });
    return {
      ...page,
      changes: page.changes.filter((change) => readsChange(kinds, change)),
    };
  }
}
