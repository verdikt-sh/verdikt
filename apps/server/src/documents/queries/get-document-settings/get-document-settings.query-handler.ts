import { Inject, Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";

import {
  DOCUMENT_SETTINGS_REPOSITORY,
  type DocumentSettingsRepositoryPort,
} from "~/documents/database/document-settings.repository.port";
import { GetDocumentSettingsQuery } from "~/documents/queries/get-document-settings/get-document-settings.query";
import type { GetDocumentSettingsResponseDto } from "~/documents/queries/get-document-settings/get-document-settings.response.dto";

@QueryHandler(GetDocumentSettingsQuery)
@Injectable()
export class GetDocumentSettingsQueryHandler implements IQueryHandler<GetDocumentSettingsQuery> {
  public constructor(
    @Inject(DOCUMENT_SETTINGS_REPOSITORY)
    private readonly settings: DocumentSettingsRepositoryPort,
  ) {}

  public async execute(): Promise<GetDocumentSettingsResponseDto> {
    return this.settings.read();
  }
}
