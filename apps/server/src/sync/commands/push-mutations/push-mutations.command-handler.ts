import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { inBatches } from "@repo/core/libs/async/in-batches";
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

const BLOB_LOOKUPS_AT_ONCE = 10;

interface BlobsInput {
  organizationId: string;
  readings: readonly MutationReading[];
}

@CommandHandler(PushMutationsCommand)
@Injectable()
export class PushMutationsCommandHandler implements ICommandHandler<PushMutationsCommand> {
  readonly #registry = new MutationRegistry();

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
    const read = props.mutations.map(({ id, name, args }) => ({
      id,
      reading: this.#registry.read(name, args),
    }));
    const held = await this.heldBlobs({
      organizationId,
      readings: read.map(({ reading }) => reading),
    });
    const results: PushResultDto[] = [];
    for (const { id, reading: asked } of read) {
      const reading = this.withBlob(asked, held);
      const client = {
        memberId: props.memberId,
        clientId: props.clientId,
        mutationId: id,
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
      results.push(this.resultOf(id, applied));
    }
    return {
      results,
      lastMutationId: await this.sync.lastMutationId(props.clientId),
      reached: await this.sync.reached(organizationId),
    };
  }

  private async heldBlobs({
    organizationId,
    readings,
  }: BlobsInput): Promise<ReadonlySet<string>> {
    const hashes = new Set<string>();
    for (const reading of readings) {
      const hash = this.neededBlob(reading);
      if (hash !== null) {
        hashes.add(hash);
      }
    }
    const held = await inBatches([...hashes], {
      size: BLOB_LOOKUPS_AT_ONCE,
      map: async (hash) =>
        (await this.documents.hasBlob({ organizationId, hash })) ? hash : null,
    });
    return new Set(held.filter((hash) => hash !== null));
  }

  private neededBlob({ mutation }: MutationReading): string | null {
    return mutation?.name === SYNC_MUTATION_NAMES.DOCUMENT_SAVE &&
      mutation.args.deletedAt === null
      ? mutation.args.contentHash
      : null;
  }

  private withBlob(
    reading: MutationReading,
    held: ReadonlySet<string>,
  ): MutationReading {
    const hash = this.neededBlob(reading);
    return hash === null || held.has(hash)
      ? reading
      : { mutation: null, refusal: SYNC_REFUSAL_CODES.BLOB_NOT_FOUND };
  }

  private resultOf(id: number, applied: Applied): PushResultDto {
    return {
      id,
      status: applied.status,
      code: applied.status === "refused" ? applied.code : null,
    };
  }
}
