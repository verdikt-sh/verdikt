import {
  type CommentSaveArgs,
  SYNC_MUTATION_NAMES,
  commentSaveArgsSchema,
} from "@repo/server-contract/sync.contract";

export interface CommentSaveMutation {
  name: typeof SYNC_MUTATION_NAMES.COMMENT_SAVE;
  args: CommentSaveArgs;
  target: { table: "comment"; id: string };
  parent: { table: "comment_thread"; id: string; attach: "reader" };
}

export class CommentSaveReader {
  public read(args: unknown): CommentSaveMutation | null {
    const parsed = commentSaveArgsSchema.safeParse(args);
    if (!parsed.success) {
      return null;
    }
    const { body, deletedAt } = parsed.data;
    if (body === "" && deletedAt === null) {
      return null;
    }
    return {
      name: SYNC_MUTATION_NAMES.COMMENT_SAVE,
      args: parsed.data,
      target: { table: "comment", id: parsed.data.id },
      parent: {
        table: "comment_thread",
        id: parsed.data.threadId,
        attach: "reader",
      },
    };
  }
}
