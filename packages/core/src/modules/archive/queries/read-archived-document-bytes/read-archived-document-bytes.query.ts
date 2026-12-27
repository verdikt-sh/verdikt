import { Query } from "@nestjs/cqrs";
import type { DrawnFile } from "@repo/core/modules/document/document.service";

export interface ReadArchivedDocumentBytesProps {
  taskId: string;
  path: string;
}

export class ReadArchivedDocumentBytesQuery extends Query<DrawnFile | null> {
  public constructor(public readonly props: ReadArchivedDocumentBytesProps) {
    super();
  }
}
