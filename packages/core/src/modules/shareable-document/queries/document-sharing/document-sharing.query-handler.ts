import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { DocumentSharingQuery } from "@repo/core/modules/shareable-document/queries/document-sharing/document-sharing.query";
import type { DocumentSharingResponseDto } from "@repo/core/modules/shareable-document/queries/document-sharing/document-sharing.response.dto";
import { DocumentSharingService } from "@repo/core/modules/shareable-document/services/document-sharing/document-sharing.service";

@QueryHandler(DocumentSharingQuery)
@Injectable()
export class DocumentSharingQueryHandler implements IQueryHandler<DocumentSharingQuery> {
  public constructor(private readonly sharing: DocumentSharingService) {}

  public async execute({
    props,
  }: DocumentSharingQuery): Promise<DocumentSharingResponseDto> {
    return { items: await this.sharing.heldBack(props.taskId) };
  }
}
