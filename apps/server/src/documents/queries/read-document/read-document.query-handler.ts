import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { documentKindOf } from "@repo/server-contract/document-path";

import { AccountsService } from "~/accounts/accounts.service";
import { BlobStoreService } from "~/blob-store/blob-store.service";
import { DocumentRepository } from "~/documents/database/document.repository";
import { blobKeyOf } from "~/documents/domain/document/blob-key";
import { DocumentNotFoundException } from "~/documents/domain/document/document.exceptions";
import { ReadDocumentQuery } from "~/documents/queries/read-document/read-document.query";
import type { ReadDocumentResponseDto } from "~/documents/queries/read-document/read-document.response.dto";

@QueryHandler(ReadDocumentQuery)
@Injectable()
export class ReadDocumentQueryHandler implements IQueryHandler<ReadDocumentQuery> {
  public constructor(
    private readonly documents: DocumentRepository,
    private readonly blobs: BlobStoreService,
    private readonly accounts: AccountsService,
  ) {}

  public async execute({
    props,
  }: ReadDocumentQuery): Promise<ReadDocumentResponseDto> {
    const organizationId = this.accounts.organizationId();
    const document = await this.documents.visible({
      organizationId,
      memberId: props.memberId,
      id: props.id,
    });
    const kind = document === null ? null : documentKindOf(document.path);
    const bytes =
      document === null
        ? null
        : await this.blobs.get(blobKeyOf(organizationId, document.contentHash));
    if (kind === null || bytes === null) {
      throw new DocumentNotFoundException();
    }
    return { kind, bytes };
  }
}
