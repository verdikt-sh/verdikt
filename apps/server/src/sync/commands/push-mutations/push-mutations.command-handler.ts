import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { SYNC_REFUSAL_CODES } from "@repo/server-contract/errors";
import { SYNC_MUTATION_NAMES } from "@repo/server-contract/sync.contract";

import { AccountsService } from "~/accounts/accounts.service";
import { DocumentsService } from "~/documents/documents.service";
import { PushMutationsCommand } from "~/sync/commands/push-mutations/push-mutations.command";
import type {
  PushMutationsResponseDto,
  PushResultDto,
} from "~/sync/commands/push-mutations/push-mutations.response.dto";
import { type Applied, SyncRepository } from "~/sync/database/sync.repository";
import {
  MutationRegistry,
  type MutationReading,
} from "~/sync/domain/mutation/mutation";

interface ReadingInput {
  organizationId: string;
  registry: MutationRegistry;
  pushed: { name: string; args: Record<string, unknown> };
}

@CommandHandler(PushMutationsCommand)
@Injectable()
export class PushMutationsCommandHandler implements ICommandHandler<PushMutationsCommand> {
  public constructor(
    private readonly sync: SyncRepository,
    private readonly accounts: AccountsService,
    private readonly clock: ClockService,
    private readonly documents: DocumentsService,
  ) {}

  public async execute({
    props,
  }: PushMutationsCommand): Promise<PushMutationsResponseDto> {
    const organizationId = this.accounts.organizationId();
    const registry = new MutationRegistry(await this.documents.settings());
    const results: PushResultDto[] = [];
    for (const pushed of props.mutations) {
      const reading = await this.readingOf({
        organizationId,
        registry,
        pushed,
      });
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
            });
      results.push(this.resultOf(pushed.id, applied));
    }
    return {
      results,
      lastMutationId: await this.sync.lastMutationId(props.clientId),
      reached: await this.sync.reached(organizationId),
    };
  }

  private async readingOf({
    organizationId,
    registry,
    pushed,
  }: ReadingInput): Promise<MutationReading> {
    const reading = registry.read(pushed.name, pushed.args);
    const { mutation } = reading;
    if (
      mutation?.name !== SYNC_MUTATION_NAMES.DOCUMENT_SAVE ||
      mutation.args.deletedAt !== null ||
      (await this.documents.hasBlob({
        organizationId,
        hash: mutation.args.contentHash,
      }))
    ) {
      return reading;
    }
    return { mutation: null, refusal: SYNC_REFUSAL_CODES.BLOB_NOT_FOUND };
  }

  private resultOf(id: number, applied: Applied): PushResultDto {
    return {
      id,
      status: applied.status,
      code: applied.status === "refused" ? applied.code : null,
    };
  }
}
