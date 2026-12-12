import {
  type DocumentSettings,
  documentKindOf,
  sharingOf,
} from "@repo/server-contract/document-path";
import {
  type DocumentSaveArgs,
  SYNC_MUTATION_NAMES,
  documentSaveArgsSchema,
} from "@repo/server-contract/sync.contract";

export interface DocumentSaveMutation {
  name: typeof SYNC_MUTATION_NAMES.DOCUMENT_SAVE;
  args: DocumentSaveArgs;
  target: { table: "document"; id: string };
  parent: { table: "task"; id: string; attach: "owner" };
}

function fits(args: DocumentSaveArgs, settings: DocumentSettings): boolean {
  const kind = documentKindOf(args.path);
  return (
    kind !== null &&
    (args.deletedAt !== null ||
      sharingOf(kind, args.size, settings) === "shared")
  );
}

export class DocumentSaveReader {
  public constructor(private readonly settings: DocumentSettings) {}

  public read(args: unknown): DocumentSaveMutation | null {
    const parsed = documentSaveArgsSchema.safeParse(args);
    if (!parsed.success || !fits(parsed.data, this.settings)) {
      return null;
    }
    return {
      name: SYNC_MUTATION_NAMES.DOCUMENT_SAVE,
      args: parsed.data,
      target: { table: "document", id: parsed.data.id },
      parent: { table: "task", id: parsed.data.taskId, attach: "owner" },
    };
  }
}
