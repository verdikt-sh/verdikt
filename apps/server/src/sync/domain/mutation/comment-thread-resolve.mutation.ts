import {
  type CommentThreadResolveArgs,
  SYNC_MUTATION_NAMES,
  commentThreadResolveArgsSchema,
} from "@repo/server-contract/sync.contract";

export interface CommentThreadResolveMutation {
  name: typeof SYNC_MUTATION_NAMES.COMMENT_THREAD_RESOLVE;
  args: CommentThreadResolveArgs;
  target: { table: "comment_thread"; id: string };
  parent: { table: "comment_thread"; id: string; attach: "reader" };
}

export class CommentThreadResolveReader {
  public read(args: unknown): CommentThreadResolveMutation | null {
    const parsed = commentThreadResolveArgsSchema.safeParse(args);
    if (!parsed.success) {
      return null;
    }
    return {
      name: SYNC_MUTATION_NAMES.COMMENT_THREAD_RESOLVE,
      args: parsed.data,
      target: { table: "comment_thread", id: parsed.data.id },
      parent: { table: "comment_thread", id: parsed.data.id, attach: "reader" },
    };
  }
}
