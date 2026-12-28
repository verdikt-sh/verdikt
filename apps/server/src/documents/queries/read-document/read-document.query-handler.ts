import { Inject, Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { isDocumentText } from "@repo/server-contract/document-content";
import {
  type DocumentKind,
  documentKindOf,
  drawnMediaTypeOf,
  isTextDocumentKind,
} from "@repo/server-contract/document-path";
import {
  DOCUMENT_BYTES_CONTENT_TYPE,
  DOCUMENT_CONTENT_TYPE,
} from "@repo/server-contract/documents.contract";

import { AccountsService } from "~/accounts/accounts.service";
import { BlobStoreService } from "~/blob-store/blob-store.service";
import {
  DOCUMENT_REPOSITORY,
  type DocumentRepositoryPort,
} from "~/documents/database/document.repository.port";
import { blobKeyOf } from "~/documents/domain/document/blob-key";
import { DocumentNotFoundException } from "~/documents/domain/document/document.exceptions";
import { ReadDocumentQuery } from "~/documents/queries/read-document/read-document.query";
import type { ReadDocumentResponseDto } from "~/documents/queries/read-document/read-document.response.dto";

function mediaTypeOf(kind: DocumentKind, path: string): string {
  if (isTextDocumentKind(kind)) {
    return DOCUMENT_CONTENT_TYPE;
  }
  return drawnMediaTypeOf(path) ?? DOCUMENT_BYTES_CONTENT_TYPE;
}

@QueryHandler(ReadDocumentQuery)
@Injectable()
export class ReadDocumentQueryHandler implements IQueryHandler<ReadDocumentQuery> {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(DOCUMENT_REPOSITORY)
    private readonly documents: DocumentRepositoryPort,
    private readonly blobs: BlobStoreService,
    private readonly accounts: AccountsService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "documents" });
  }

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
      document === null || kind === null || !props.kinds.includes(kind)
        ? null
        : await this.blobs.get(blobKeyOf(organizationId, document.contentHash));
    if (document === null || kind === null || bytes === null) {
      throw new DocumentNotFoundException();
    }
    if (isTextDocumentKind(kind) && !isDocumentText(bytes)) {
      this.logger.warn(
        "a text document was not served: its content is not text",
        { documentId: document.id, contentHash: document.contentHash, kind },
      );
      throw new DocumentNotFoundException();
    }
    return { kind, mediaType: mediaTypeOf(kind, document.path), bytes };
  }
}
