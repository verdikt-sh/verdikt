import { Inject, Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";

import { AccountsService } from "~/accounts/accounts.service";
import {
  DOCUMENT_REPOSITORY,
  type DocumentRepositoryPort,
} from "~/documents/database/document.repository.port";
import { ListTaskDocumentsQuery } from "~/documents/queries/list-task-documents/list-task-documents.query";
import type { ListTaskDocumentsResponseDto } from "~/documents/queries/list-task-documents/list-task-documents.response.dto";

@QueryHandler(ListTaskDocumentsQuery)
@Injectable()
export class ListTaskDocumentsQueryHandler implements IQueryHandler<ListTaskDocumentsQuery> {
  public constructor(
    @Inject(DOCUMENT_REPOSITORY)
    private readonly documents: DocumentRepositoryPort,
    private readonly accounts: AccountsService,
  ) {}

  public async execute({
    props,
  }: ListTaskDocumentsQuery): Promise<ListTaskDocumentsResponseDto> {
    return {
      documents: await this.documents.ofTask({
        organizationId: this.accounts.organizationId(),
        memberId: props.memberId,
        taskId: props.taskId,
      }),
    };
  }
}
