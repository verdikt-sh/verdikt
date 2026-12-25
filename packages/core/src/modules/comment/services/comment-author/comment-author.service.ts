import { Injectable } from "@nestjs/common";
import {
  PreferenceService,
  type WriteIdentity,
} from "@repo/core/modules/preference/preference.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import { TaskService } from "@repo/core/modules/task/task.service";

const NAMELESS_AUTHOR = "You";

export interface CommentAuthor {
  id: string;
  orgId: string;
  name: string;
}

export interface CommentNaming {
  author: CommentAuthor;
  memberNames: ReadonlyMap<string, string>;
}

export interface AuthorNamingInput {
  at: Date;
  orgId: string | null;
}

export interface TaskNamingInput {
  at: Date;
  taskId: string;
}

export interface ThreadNamingInput {
  at: Date;
  thread: { taskId: string; orgId: string };
}

@Injectable()
export class CommentAuthorService {
  public constructor(
    private readonly preferences: PreferenceService,
    private readonly server: ServerService,
    private readonly tasks: TaskService,
  ) {}

  public async naming({
    at,
    orgId,
  }: AuthorNamingInput): Promise<CommentNaming> {
    return this.named(await this.writer({ at, orgId }));
  }

  public writer({ at, orgId }: AuthorNamingInput): Promise<WriteIdentity> {
    return this.preferences.writeIdentity(at, orgId);
  }

  public async named(identity: WriteIdentity): Promise<CommentNaming> {
    const memberNames = await this.server.memberNames(identity.orgId);
    const author = {
      id: identity.owner,
      orgId: identity.orgId,
      name: memberNames.get(identity.owner) ?? NAMELESS_AUTHOR,
    };
    return { author, memberNames };
  }

  public async namingOfTask(input: TaskNamingInput): Promise<CommentNaming> {
    return this.named(await this.writerOfTask(input));
  }

  public async writerOfTask({
    at,
    taskId,
  }: TaskNamingInput): Promise<WriteIdentity> {
    const owner = await this.tasks.ownerOf(taskId);
    const orgId = owner?.orgId ?? (await this.server.shownOrganisation());
    return this.writer({ at, orgId });
  }

  public async namingInThread(
    input: ThreadNamingInput,
  ): Promise<CommentNaming> {
    return this.named(await this.writerInThread(input));
  }

  public async writerInThread({
    at,
    thread,
  }: ThreadNamingInput): Promise<WriteIdentity> {
    const owner = await this.tasks.ownerOf(thread.taskId);
    return this.writer({ at, orgId: owner?.orgId ?? thread.orgId });
  }

  public async current(at: Date): Promise<CommentAuthor> {
    const orgId = await this.server.shownOrganisation();
    return (await this.naming({ at, orgId })).author;
  }
}
