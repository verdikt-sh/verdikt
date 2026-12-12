import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";

import { DocumentSettingsRepository } from "~/documents/database/document-settings.repository";
import { GetDocumentSettingsQuery } from "~/documents/queries/get-document-settings/get-document-settings.query";
import type { GetDocumentSettingsResponseDto } from "~/documents/queries/get-document-settings/get-document-settings.response.dto";

@QueryHandler(GetDocumentSettingsQuery)
@Injectable()
export class GetDocumentSettingsQueryHandler implements IQueryHandler<GetDocumentSettingsQuery> {
  public constructor(private readonly settings: DocumentSettingsRepository) {}

  public async execute(): Promise<GetDocumentSettingsResponseDto> {
    return this.settings.read();
  }
}
