import { Query } from "@nestjs/cqrs";

import type { GetDocumentSettingsResponseDto } from "~/documents/queries/get-document-settings/get-document-settings.response.dto";

export class GetDocumentSettingsQuery extends Query<GetDocumentSettingsResponseDto> {}
