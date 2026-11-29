import {
  type CommentThreadSaveArgs,
  SYNC_MUTATION_NAMES,
  commentThreadSaveArgsSchema,
} from "@repo/server-contract/sync.contract";

const COMMENTED_DOCUMENT = /\.md$/iu;

export interface CommentThreadSaveMutation {
  name: typeof SYNC_MUTATION_NAMES.COMMENT_THREAD_SAVE;
  args: CommentThreadSaveArgs;
  target: { table: "comment_thread"; id: string };
  parent: { table: "task"; id: string; attach: "reader" };
}

export class CommentThreadSaveReader {
  public read(args: unknown): CommentThreadSaveMutation | null {
    const parsed = commentThreadSaveArgsSchema.safeParse(args);
    if (!parsed.success || !COMMENTED_DOCUMENT.test(parsed.data.path)) {
      return null;
    }
    return {
      name: SYNC_MUTATION_NAMES.COMMENT_THREAD_SAVE,
      args: parsed.data,
      target: { table: "comment_thread", id: parsed.data.id },
      parent: { table: "task", id: parsed.data.taskId, attach: "reader" },
    };
  }
}
