import { Inject, Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { SYNC_MUTATION_NAMES } from "@repo/server-contract/sync.contract";

import { AccountsService } from "~/accounts/accounts.service";
import { DocumentsService } from "~/documents/documents.service";
import { StorageService } from "~/storage/storage.service";
import { PushMutationsCommand } from "~/sync/commands/push-mutations/push-mutations.command";
import type {
  PushMutationsResponseDto,
  PushResultDto,
} from "~/sync/commands/push-mutations/push-mutations.response.dto";
import {
  SYNC_REPOSITORY,
  type Applied,
  type SyncRepositoryPort,
} from "~/sync/database/sync.repository.port";
import {
  type Mutation,
  MutationRegistry,
} from "~/sync/domain/mutation/mutation";
import { DocumentBlobsService } from "~/sync/services/document-blobs.service";

const COMMENT_SAVES: ReadonlySet<string> = new Set([
  SYNC_MUTATION_NAMES.COMMENT_SAVE,
  SYNC_MUTATION_NAMES.COMMENT_THREAD_SAVE,
]);

@CommandHandler(PushMutationsCommand)
@Injectable()
export class PushMutationsCommandHandler implements ICommandHandler<PushMutationsCommand> {
  public constructor(
    @Inject(SYNC_REPOSITORY) private readonly sync: SyncRepositoryPort,
    private readonly accounts: AccountsService,
    private readonly clock: ClockService,
    private readonly documents: DocumentsService,
    private readonly storage: StorageService,
    private readonly blobs: DocumentBlobsService,
    @Inject(LoggingService)
    private readonly logger: Pick<LoggingService, "warn">,
  ) {}

  public async execute({
    props,
  }: PushMutationsCommand): Promise<PushMutationsResponseDto> {
    const organizationId = this.accounts.organizationId();
    const registry = new MutationRegistry(await this.documents.settings());
    const results: PushResultDto[] = [];
    for (const pushed of props.mutations) {
      const reading = registry.read(pushed.name, pushed.args);
      const client = {
        memberId: props.memberId,
        clientId: props.clientId,
        mutationId: pushed.id,
        at: this.clock.now(),
      };
      const applied =
        reading.mutation === null
          ? await this.sync.recordRefusal({ ...client, code: reading.refusal })
          : await this.sync.apply({
              ...client,
              organizationId,
              mutation: reading.mutation,
              managesLabels: props.managesLabels,
              keep: await this.keeps(reading.mutation),
              hasBlob: (hash) =>
                this.documents.hasBlob({ organizationId, hash }),
            });
      if (applied.status === "applied" && applied.prunedHash !== null) {
        await this.eraseUnused(applied.prunedHash);
      }
      results.push(this.resultOf(pushed.id, applied));
    }
    return {
      results,
      lastMutationId: await this.sync.lastMutationId(props.clientId),
      reached: await this.sync.reached(organizationId),
    };
  }

  private async keeps({ name }: Mutation): Promise<boolean> {
    if (name === SYNC_MUTATION_NAMES.DOCUMENT_SAVE) {
      return this.storage.keeps("documents");
    }
    return !COMMENT_SAVES.has(name) || (await this.storage.keeps("comments"));
  }

  private async eraseUnused(hash: string): Promise<void> {
    try {
      await this.blobs.eraseUnused(hash);
    } catch (error) {
      this.logger.warn("a content the server does not keep was not erased", {
        err: error,
      });
    }
  }

  private resultOf(id: number, applied: Applied): PushResultDto {
    return {
      id,
      status: applied.status,
      code: applied.status === "refused" ? applied.code : null,
    };
  }
}
