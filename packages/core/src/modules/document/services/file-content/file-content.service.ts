import { basename, extname } from "node:path";

import { Injectable } from "@nestjs/common";
import {
  DocumentNotDrawnException,
  DocumentTooLargeToShowException,
} from "@repo/core/modules/document/domain/document/document.exceptions";
import {
  DRAWN_MAX_BYTES,
  type FileKind,
} from "@repo/core/modules/document/domain/document/document.types";
import { FileKindDomainService } from "@repo/core/modules/document/domain/services/file-kind/file-kind.domain-service";
import type { DocumentBytesResponseDto } from "@repo/core/modules/document/queries/read-document-bytes/read-document-bytes.response.dto";
import type { FileContentResponseDto } from "@repo/core/modules/document/queries/read-document/read-document.response.dto";
import {
  type WorktreeFileTarget,
  WorktreeService,
} from "@repo/core/modules/worktree/worktree.service";
import {
  DOCUMENT_EXTENSIONS,
  drawnMediaTypeOf,
} from "@repo/server-contract/document-path";

const MAX_BYTES = 5 * 1024 * 1024;

export interface FileBytes {
  path: string;
  bytes: Uint8Array;
  modifiedAt: Date;
}

export type UndatedFileContent = Omit<FileContentResponseDto, "modifiedAt">;

interface SizedFile {
  path: string;
  size: number;
  bytes: Uint8Array;
  complete: boolean;
}

interface ReadFile extends SizedFile {
  modifiedAt: Date;
}

@Injectable()
export class FileContentService {
  public constructor(
    private readonly worktrees: WorktreeService,
    private readonly kinds: FileKindDomainService,
  ) {}

  public async read(
    taskId: string,
    target: WorktreeFileTarget,
  ): Promise<FileContentResponseDto | null> {
    const file = await this.worktrees.readFile(taskId, {
      ...target,
      maxBytes: MAX_BYTES,
      sniffBytes: this.kinds.sniffBytes,
    });
    return file === null ? null : this.contentOf(file);
  }

  public async fingerprintAt(
    taskId: string,
    path: string,
  ): Promise<string | null> {
    const file = await this.worktrees.readFile(taskId, {
      path,
      maxBytes: MAX_BYTES,
      sniffBytes: 0,
    });
    return file?.complete === true ? this.fingerprintOf(file.bytes) : null;
  }

  public async kindsOf(
    taskId: string,
    paths: readonly string[],
  ): Promise<(FileKind | null)[]> {
    const heads = await this.worktrees.probeFiles(taskId, {
      paths,
      sniffBytes: this.kinds.sniffBytes,
    });
    return paths.map((path, index) => {
      const head = heads[index] ?? null;
      return head === null ? null : this.kindOf(path, head);
    });
  }

  public mediaTypeToDraw(path: string): string {
    const mediaType = drawnMediaTypeOf(path);
    if (mediaType === null) {
      throw new DocumentNotDrawnException(`${path} is not an image or a PDF`);
    }
    return mediaType;
  }

  public refuseTooLargeToShow(path: string, size: number): void {
    if (size > DRAWN_MAX_BYTES) {
      throw new DocumentTooLargeToShowException(
        `${path} is larger than ${DRAWN_MAX_BYTES} bytes`,
      );
    }
  }

  public async readDrawn(
    taskId: string,
    path: string,
  ): Promise<DocumentBytesResponseDto | null> {
    const mediaType = this.mediaTypeToDraw(path);
    const file = await this.worktrees.readFile(taskId, {
      path,
      maxBytes: DRAWN_MAX_BYTES,
      sniffBytes: 0,
    });
    if (file === null) {
      return null;
    }
    this.refuseTooLargeToShow(path, file.size);
    return {
      name: basename(file.path),
      bytes: file.bytes,
      mediaType,
      size: file.size,
    };
  }

  public fileOf({
    path,
    bytes,
    modifiedAt,
  }: FileBytes): Promise<FileContentResponseDto> {
    return this.contentOf({ ...this.sized({ path, bytes }), modifiedAt });
  }

  public undatedOf(
    file: Omit<FileBytes, "modifiedAt">,
  ): Promise<UndatedFileContent> {
    return this.textOf(this.sized(file));
  }

  private sized({ path, bytes }: Omit<FileBytes, "modifiedAt">): SizedFile {
    const complete = bytes.length <= MAX_BYTES;
    return {
      path,
      size: bytes.length,
      bytes: complete ? bytes : bytes.subarray(0, this.kinds.sniffBytes),
      complete,
    };
  }

  private kindOf(path: string, head: Uint8Array): FileKind {
    const kind =
      DOCUMENT_EXTENSIONS.get(extname(path).toLowerCase())?.kind ?? null;
    return this.kinds.of({ path, head, kind });
  }

  private async contentOf(file: ReadFile): Promise<FileContentResponseDto> {
    return {
      ...(await this.textOf(file)),
      modifiedAt: file.modifiedAt.toISOString(),
    };
  }

  private async textOf(file: SizedFile): Promise<UndatedFileContent> {
    const kind = this.kindOf(
      file.path,
      file.bytes.subarray(0, this.kinds.sniffBytes),
    );
    const known = { size: file.size };
    if (!file.complete) {
      return { kind, ...known, ...this.unread(), tooLarge: true };
    }
    const content = kind === "other" ? null : this.kinds.text(file.bytes);
    if (content === null) {
      return { kind: "other", ...known, ...this.unread(), tooLarge: false };
    }
    return {
      kind,
      ...known,
      content,
      fingerprint: await this.fingerprintOf(file.bytes),
      tooLarge: false,
    };
  }

  private unread(): { content: null; fingerprint: null } {
    return { content: null, fingerprint: null };
  }

  private async fingerprintOf(bytes: Uint8Array): Promise<string> {
    const digest = await crypto.subtle.digest(
      "SHA-256",
      Uint8Array.from(bytes),
    );
    return Buffer.from(digest).toString("hex");
  }
}
