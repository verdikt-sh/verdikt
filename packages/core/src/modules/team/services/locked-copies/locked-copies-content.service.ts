import { Injectable } from "@nestjs/common";
import type { MemberTaskDetail } from "@repo/core/modules/team/domain/board/board.types";
import { LockedCopiesFilesDomainService } from "@repo/core/modules/team/domain/services/locked-copies-files/locked-copies-files.domain-service";
import { BoardService } from "@repo/core/modules/team/services/board/board.service";
import { MemberDocumentService } from "@repo/core/modules/team/services/member-document/member-document.service";
import type {
  LockedCopiesFiles,
  LockedCopy,
} from "@repo/core/modules/worktree/worktree.service";

@Injectable()
export class LockedCopiesContentService {
  public constructor(
    private readonly board: BoardService,
    private readonly documents: MemberDocumentService,
    private readonly files: LockedCopiesFilesDomainService,
  ) {}

  public async of(memberTaskId: string): Promise<LockedCopiesFiles | null> {
    const detail = await this.board.task(memberTaskId);
    return detail === null ? null : this.ofDetail(detail);
  }

  public signatureOf(detail: MemberTaskDetail): string {
    return JSON.stringify(
      detail.documents
        .map(({ path, contentHash }) => [path, contentHash])
        .toSorted(([left = ""], [right = ""]) => left.localeCompare(right)),
    );
  }

  public async ofDetail(detail: MemberTaskDetail): Promise<LockedCopiesFiles> {
    const copies = await Promise.all(
      detail.documents.flatMap((document) => {
        const path = this.files.lockedCopyOf(document.path);
        return path === null
          ? []
          : [
              this.documents
                .bytesOfDocument(document)
                .then((content) => ({ path, content })),
            ];
      }),
    );
    const files: LockedCopy[] = [];
    const kept: string[] = [];
    for (const { path, content } of copies) {
      if (content === null) {
        kept.push(path);
      } else {
        files.push({ path, content });
      }
    }
    return { files, kept };
  }
}
