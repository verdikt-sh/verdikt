import { Command } from "@nestjs/cqrs";
import type { DocumentKind } from "@repo/server-contract/document-path";

import type { UploadDocumentResponseDto } from "~/documents/commands/upload-document/upload-document.response.dto";

export interface UploadDocumentProps {
  hash: string;
  bytes: Uint8Array;
  kind: DocumentKind | null;
}

export class UploadDocumentCommand extends Command<UploadDocumentResponseDto> {
  public constructor(public readonly props: UploadDocumentProps) {
    super();
  }
}
