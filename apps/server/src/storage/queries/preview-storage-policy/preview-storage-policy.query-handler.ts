import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";

import { PreviewStoragePolicyQuery } from "~/storage/queries/preview-storage-policy/preview-storage-policy.query";
import type { PreviewStoragePolicyResponseDto } from "~/storage/queries/preview-storage-policy/preview-storage-policy.response.dto";
import { StorageService } from "~/storage/storage.service";
import { StoredKindsService } from "~/storage/stored-kinds.service";

@QueryHandler(PreviewStoragePolicyQuery)
@Injectable()
export class PreviewStoragePolicyQueryHandler implements IQueryHandler<PreviewStoragePolicyQuery> {
  public constructor(
    private readonly storage: StorageService,
    private readonly kinds: StoredKindsService,
  ) {}

  public async execute({
    props: { kind, limits },
  }: PreviewStoragePolicyQuery): Promise<PreviewStoragePolicyResponseDto> {
    const { revision } = await this.storage.policyOf(kind);
    const { bytes, count } = await this.kinds.get(kind).preview(limits);
    return { bytes, count, revision };
  }
}
