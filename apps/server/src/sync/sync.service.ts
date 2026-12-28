import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  type OnApplicationShutdown,
} from "@nestjs/common";

import { AccountsService } from "~/accounts/accounts.service";
import {
  CHANGE_FEED_LIFECYCLE,
  type ChangeFeedLifecycle,
} from "~/sync/adapters/change-feed/change-feed.port";
import {
  type CommentFilters,
  type SharedTask,
  SharedContentRepository,
  type StartedThreads,
  type WrittenComments,
} from "~/sync/database/shared-content.repository";
import { type PokeAttachOptions, PokeGateway } from "~/sync/poke/poke.gateway";
import { SyncEpochService } from "~/sync/services/sync-epoch.service";

export {
  notifyReached,
  reachedSequence,
  takeSequence,
} from "~/sync/database/sync-sequence.repository";
export type {
  SharedTask,
  StartedThreads,
  WrittenComments,
} from "~/sync/database/shared-content.repository";

@Injectable()
export class SyncService
  implements BeforeApplicationShutdown, OnApplicationShutdown
{
  public constructor(
    private readonly poke: PokeGateway,
    @Inject(CHANGE_FEED_LIFECYCLE) private readonly feed: ChangeFeedLifecycle,
    private readonly sharedContent: SharedContentRepository,
    private readonly accounts: AccountsService,
    private readonly epochs: SyncEpochService,
  ) {}

  public ensureEpochOpen(): Promise<void> {
    return this.epochs.ensureOpen();
  }

  public attachPoke(options: PokeAttachOptions): void {
    this.poke.attach(options);
  }

  public async startPoke(): Promise<void> {
    await this.feed.start();
    this.poke.open();
  }

  public sharedTasks(ids: readonly string[]): Promise<SharedTask[]> {
    return this.sharedContent.tasks({
      organizationId: this.accounts.organizationId(),
      ids,
    });
  }

  public sharedRepoNames(memberId: string | null): Promise<string[]> {
    return this.sharedContent.repoNames({
      organizationId: this.accounts.organizationId(),
      memberId,
    });
  }

  public startedThreads(
    filters: Omit<CommentFilters, "organizationId">,
  ): Promise<StartedThreads[]> {
    return this.sharedContent.threads({
      ...filters,
      organizationId: this.accounts.organizationId(),
    });
  }

  public writtenComments(
    filters: Omit<CommentFilters, "organizationId">,
  ): Promise<WrittenComments[]> {
    return this.sharedContent.comments({
      ...filters,
      organizationId: this.accounts.organizationId(),
    });
  }

  public beforeApplicationShutdown(): void {
    this.poke.close();
  }

  public onApplicationShutdown(): Promise<void> {
    return this.feed.stop();
  }
}
