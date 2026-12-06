import { basename } from "node:path";
import { StringDecoder } from "node:string_decoder";

import { Injectable } from "@nestjs/common";
import type { DocumentReading } from "@repo/core/modules/document/domain/document/document.types";
import { DocumentListDomainService } from "@repo/core/modules/document/domain/services/document-list/document-list.domain-service";
import type { ListDocumentsResponseDto } from "@repo/core/modules/document/queries/list-documents/list-documents.response.dto";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

@Injectable()
export class DocumentListService {
  public readonly extensions: readonly string[];

  public constructor(
    private readonly worktrees: WorktreeService,
    private readonly documentList: DocumentListDomainService,
  ) {
    this.extensions = documentList.extensions;
  }

  public async read(taskId: string): Promise<ListDocumentsResponseDto> {
    const entries = await this.worktrees.readTaskFolder(taskId, {
      extensions: this.documentList.extensions,
      headBytes: this.documentList.headBytes,
    });
    return {
      documents: this.documentList.of(entries).map((document) => ({
        name: document.name,
        path: document.path,
        kind: document.kind,
        title: document.title,
        excerpt: document.excerpt,
        modifiedAt: document.modifiedAt.toISOString(),
        initialPrompt: document.initialPrompt,
      })),
    };
  }

  public readingOf({
    path,
    bytes,
  }: {
    path: string;
    bytes: Uint8Array;
  }): DocumentReading | null {
    return this.documentList.reading({
      name: basename(path),
      head: new StringDecoder("utf8").write(
        Buffer.from(bytes.subarray(0, this.documentList.headBytes)),
      ),
      initialPrompt: false,
    });
  }
}
