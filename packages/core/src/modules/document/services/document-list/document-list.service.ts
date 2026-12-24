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

export interface NamedBytes {
  path: string;
  bytes: Uint8Array;
}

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

  public isCommandAlone({ path, bytes }: NamedBytes): boolean {
    return this.documentList.isCommandAlone({
      initialPrompt: this.worktrees.isInitialPrompt(path),
      head: this.headOf(bytes),
    });
  }

  public readingOf({ path, bytes }: NamedBytes): DocumentReading | null {
    const name = basename(path);
    const kind = documentKindOf(name);
    if (kind === null) {
      return null;
    }
    return this.documentList.reading({
      kind,
      name,
      head: this.headOf(bytes),
      initialPrompt: false,
    });
  }

  private headOf(bytes: Uint8Array): string {
    return new StringDecoder("utf8").write(
      Buffer.from(bytes.subarray(0, this.documentList.headBytes)),
    );
  }
}
