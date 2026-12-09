import { suite } from "../../kit/cases.js";
import { noNonEntityRepositoryReturn as rule } from "./no-non-entity-repository-return.js";

const folder = "packages/core/src/modules/review/database/comment";
const repositoryFile = `${folder}/comment.repository.ts`;
const portFile = `${folder}/comment.repository.port.ts`;
const commentImport =
  'import { Comment } from "../../domain/comment.aggregate";';

suite(rule, {
  accepts: [
    {
      title:
        "The SQL comment store hands back comments in every permitted wrapper",
      file: repositoryFile,
      source: `${commentImport}
export class SqlCommentRepository {
  async findOne(id: string): Promise<Comment | null> { return null; }
  async findAll(): Promise<Comment[]> { return []; }
  async thread(): Promise<ReadonlyArray<Comment>> { return []; }
  async save(comment: Comment): Promise<void> {}
  async isResolved(id: string): Promise<boolean> { return false; }
  async deleteById(id: string): Promise<boolean> { return true; }
  async insert(comment: Comment): Promise<boolean> { return true; }
}`,
    },
    {
      title:
        "The comment store resolves a whole thread at once and says how many rows it changed",
      file: repositoryFile,
      source: `export class SqlCommentRepository {
  async markAllResolved(threadId: string): Promise<number> { return 0; }
  async deleteOlderThan(before: Date): Promise<void> {}
  async purgeDeleted(): Promise<number> { return 0; }
}`,
    },
    {
      title: "The comment port answers with replies from an entity module",
      file: portFile,
      source: `import type { Reply } from "../../domain/reply.entity";
export interface CommentRepositoryPort {
  reply(id: string): Promise<Reply | undefined>;
  replies(): Promise<Reply[]>;
  existsForTask(taskId: string): Promise<boolean>;
  store(reply: Reply): Promise<void>;
  label: string;
}`,
    },
    {
      title: "A generic store base lists items of its own type parameter",
      file: repositoryFile,
      source: `export class BaseRepository<TItem> {
  async list(): Promise<TItem[]> { return []; }
}`,
    },
    {
      title:
        "An abstract comment store base declares an ids query without a body",
      file: repositoryFile,
      source: `export abstract class BaseCommentRepository {
  abstract ids(): Promise<string[]>;
}`,
    },
    {
      title:
        "A cursor class built inside the comment store pages through the store's type parameter",
      file: repositoryFile,
      source: `export class SqlCommentRepository<TComment> {
  cursor() {
    return class CommentCursor<TPage> {
      next(): Promise<TComment[]> { return null as never; }
    };
  }
}`,
    },
    {
      title: "The comment store hides its record and count helpers",
      file: repositoryFile,
      source: `export class SqlCommentRepository {
  constructor(private readonly db: Db) {}
  private toRecord(comment: Comment): CommentRecord { return comment as never; }
  protected async count(): Promise<number> { return 0; }
}`,
    },
    {
      title: "The comment store leaves its ids query untyped",
      file: repositoryFile,
      source: `export class SqlCommentRepository {
  async ids() { return []; }
}`,
    },
    {
      title: "The comment service lists ids outside any repository file",
      file: `${folder}/comment.service.ts`,
      source: `export class CommentService {
  async ids(): Promise<string[]> { return []; }
}`,
    },
  ],
  rejects: [
    {
      title: "The comment store lists bare ids",
      file: repositoryFile,
      source: `export class SqlCommentRepository {
  async listIds(): Promise<string[]> { return []; }
}`,
      problems: [{ says: /listIds[\s\S]*no domain entity/ }],
    },
    {
      title: "The comment store leaks a Prisma row",
      file: repositoryFile,
      source: `import { comment as CommentRow } from "@prisma/client";
export class SqlCommentRepository {
  async raw(id: string): Promise<CommentRow | null> { return null; }
}`,
      problems: 1,
    },
    {
      title: "The comment store answers with ad-hoc excerpts",
      file: repositoryFile,
      source: `export class SqlCommentRepository {
  async excerpts(): Promise<{ id: string; body: string }[]> { return []; }
}`,
      problems: 1,
    },
    {
      title: "The comment store counts comments",
      file: repositoryFile,
      source: `export class SqlCommentRepository {
  async total(): Promise<number> { return 0; }
}`,
      problems: 1,
    },
    {
      title: "The comment store counts comments under a write-like name",
      file: repositoryFile,
      source: `export class SqlCommentRepository {
  async deleted(): Promise<number> { return 0; }
  async updateCount(): Promise<string> { return ""; }
}`,
      problems: 2,
    },
    {
      title: "The comment port answers with a digest DTO",
      file: portFile,
      source: `import { CommentDigestDto } from "../../queries/comment-digest.dto";
export interface CommentRepositoryPort {
  digest(id: string): Promise<CommentDigestDto | null>;
}`,
      problems: 1,
    },
    {
      title: "The comment store mixes a comment with a string",
      file: repositoryFile,
      source: `${commentImport}
export class SqlCommentRepository {
  async either(): Promise<Comment | string> { return ""; }
}`,
      problems: 1,
    },
    {
      title: "The comment store resolves a thread and answers yes or no",
      file: repositoryFile,
      source: `export class SqlCommentRepository {
  async resolve(id: string): Promise<boolean> { return true; }
}`,
      problems: [{ says: /resolve[\s\S]*boolean[\s\S]*delete/ }],
    },
    {
      title: "The comment port flushes and answers with a boolean",
      file: portFile,
      source: `export interface CommentRepositoryPort {
  flush(): boolean;
}`,
      problems: [{ says: /flush/ }],
    },
    {
      title: "Island and deleted only look like question names",
      file: repositoryFile,
      source: `export class SqlCommentRepository {
  async island(): Promise<boolean> { return true; }
  async deleted(): Promise<boolean> { return true; }
}`,
      problems: 2,
    },
    {
      title: "The thread store publicly lists open thread ids",
      file: "packages/core/src/modules/review/database/thread/thread.repository.ts",
      source: `export class SqlThreadRepository {
  public async openIds(): Promise<string[]> { return []; }
}`,
      problems: 1,
    },
    {
      title:
        "A cursor class built inside the comment store pages through its own type parameter",
      file: repositoryFile,
      source: `export class SqlCommentRepository<TComment> {
  cursor() {
    return class CommentCursor<TPage> {
      next(): Promise<TPage[]> { return null as never; }
    };
  }
}`,
      problems: [{ says: /next[\s\S]*no domain entity/, line: 4 }],
    },
    {
      title:
        "A comment cursor assigned to a constant pages through its own type parameter",
      file: repositoryFile,
      source: `export const CommentCursor = class<TPage> {
  next(): Promise<TPage[]> { return null as never; }
};`,
      problems: 1,
    },
  ],
});
