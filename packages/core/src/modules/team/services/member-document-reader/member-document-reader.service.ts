import { basename } from "node:path";

import { Injectable } from "@nestjs/common";
import {
  DocumentService,
  type DrawnFile,
  type FileContent,
} from "@repo/core/modules/document/document.service";
import type { MemberDocumentFacts } from "@repo/core/modules/team/domain/board/board.types";
import { BoardService } from "@repo/core/modules/team/services/board/board.service";
import { MemberDocumentService } from "@repo/core/modules/team/services/member-document/member-document.service";
import type { MemberDocumentInput } from "@repo/core/modules/team/services/member-document/member-document.types";

@Injectable()
export class MemberDocumentReaderService {
  public constructor(
    private readonly board: BoardService,
    private readonly memberDocuments: MemberDocumentService,
    private readonly documents: DocumentService,
  ) {}

  public async read(input: MemberDocumentInput): Promise<FileContent | null> {
    const document = await this.documentOf(input);
    if (document === null) {
      return null;
    }
    const bytes = await this.memberDocuments.obtain(document);
    return bytes === null
      ? null
      : this.documents.fileOf({
          path: input.path,
          bytes,
          modifiedAt: document.updatedAt,
        });
  }

  public async readDrawn(
    input: MemberDocumentInput,
  ): Promise<DrawnFile | null> {
    const document = await this.documentOf(input);
    if (document === null) {
      return null;
    }
    const mediaType = this.documents.mediaTypeToDraw(input.path);
    this.documents.refuseTooLargeToShow(input.path, document.size);
    const bytes = await this.memberDocuments.obtain(document);
    if (bytes === null) {
      return null;
    }
    this.documents.refuseTooLargeToShow(input.path, bytes.byteLength);
    return {
      name: basename(input.path),
      bytes,
      mediaType,
      size: bytes.byteLength,
    };
  }

  private async documentOf({
    taskId,
    path,
  }: MemberDocumentInput): Promise<MemberDocumentFacts | null> {
    const detail = await this.board.task(taskId);
    return (
      detail?.documents.find((candidate) => candidate.path === path) ?? null
    );
  }
}
