import { basename } from "node:path";
import { StringDecoder } from "node:string_decoder";

import { Injectable } from "@nestjs/common";
import type { DocumentReading } from "@repo/core/modules/document/domain/document/document.types";
import { DocumentListDomainService } from "@repo/core/modules/document/domain/services/document-list/document-list.domain-service";
import type {
  DocumentResponseDto,
  ListDocumentsResponseDto,
} from "@repo/core/modules/document/queries/list-documents/list-documents.response.dto";
import { DocumentFingerprintService } from "@repo/core/modules/document/services/document-fingerprint/document-fingerprint.service";
import { VariantService } from "@repo/core/modules/variant/variant.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import {
  documentKindOf,
  isTaskDocument,
} from "@repo/server-contract/document-path";

export interface NamedBytes {
  path: string;
  bytes: Uint8Array;
}

type UnreadDocument = Omit<DocumentResponseDto, "fingerprint">;

@Injectable()
export class DocumentListService {
  public constructor(
    private readonly worktrees: WorktreeService,
    private readonly documentList: DocumentListDomainService,
    private readonly variants: VariantService,
    private readonly fingerprints: DocumentFingerprintService,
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
    const documents = this.documentList.of(heads).map((document) => ({
      ...document,
      modifiedAt: document.modifiedAt.toISOString(),
    }));
    const variantDocuments = await this.variantDocumentsOf(taskId);
    const fingerprints = await this.fingerprints.ofNamesakes(taskId, [
      ...documents,
      ...variantDocuments,
    ]);
    const printed = (listed: UnreadDocument): DocumentResponseDto => ({
      name: listed.name,
      path: listed.path,
      kind: listed.kind,
      title: listed.title,
      excerpt: listed.excerpt,
      modifiedAt: listed.modifiedAt,
      initialPrompt: listed.initialPrompt,
      fingerprint: fingerprints.get(listed.path) ?? null,
    });
    return {
      documents: documents.map(printed),
      variantDocuments: variantDocuments.map(printed),
    };
  }

  private async variantDocumentsOf(taskId: string): Promise<UnreadDocument[]> {
    const written = await this.variants.variantDocuments(taskId);
    const heads = await this.worktrees.probeFiles(taskId, {
      paths: written.map(({ path }) => path),
      sniffBytes: this.documentList.headBytes,
    });
    return written.flatMap(({ name, path, modifiedAt }, index) => {
      const bytes = heads[index] ?? null;
      const reading =
        bytes === null ? null : this.readingOf({ path: name, bytes });
      return reading === null
        ? []
        : [{ name, path, modifiedAt, initialPrompt: false, ...reading }];
    });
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
