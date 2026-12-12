import { basename } from "node:path";
import { StringDecoder } from "node:string_decoder";

import { Injectable } from "@nestjs/common";
import type { DocumentReading } from "@repo/core/modules/document/domain/document/document.types";
import { DocumentListDomainService } from "@repo/core/modules/document/domain/services/document-list/document-list.domain-service";
import type { ListDocumentsResponseDto } from "@repo/core/modules/document/queries/list-documents/list-documents.response.dto";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  documentKindOf,
  isTaskDocument,
} from "@repo/server-contract/document-path";

@Injectable()
export class DocumentListService {
  public constructor(
    private readonly worktrees: WorktreeService,
    private readonly documentList: DocumentListDomainService,
  ) {}

  public isDocument(name: string): boolean {
    return isTaskDocument(name);
  }

  public async read(taskId: string): Promise<ListDocumentsResponseDto> {
    const entries = await this.worktrees.readTaskFolder(taskId, {
      keep: isTaskDocument,
      headBytes: this.documentList.headBytes,
    });
    const heads = entries.flatMap((entry) => {
      const kind = documentKindOf(entry.name);
      return kind === null ? [] : [{ ...entry, kind }];
    });
    return {
      documents: this.documentList.of(heads).map((document) => ({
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
    const name = basename(path);
    const kind = documentKindOf(name);
    if (kind === null) {
      return null;
    }
    return this.documentList.reading({
      kind,
      name,
      head: new StringDecoder("utf8").write(
        Buffer.from(bytes.subarray(0, this.documentList.headBytes)),
      ),
      initialPrompt: false,
    });
  }
}
