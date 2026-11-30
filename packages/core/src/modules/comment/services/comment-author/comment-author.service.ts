import { Injectable } from "@nestjs/common";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { ServerService } from "@repo/core/modules/server/server.service";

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

@Injectable()
export class CommentAuthorService {
  public constructor(
    private readonly preferences: PreferenceService,
    private readonly server: ServerService,
  ) {}

  public async naming(at: Date): Promise<CommentNaming> {
    const [identity, memberNames] = await Promise.all([
      this.preferences.writeIdentity(at),
      this.server.memberNames(),
    ]);
    const author = {
      id: identity.owner,
      orgId: identity.orgId,
      name: memberNames.get(identity.owner) ?? NAMELESS_AUTHOR,
    };
    return { author, memberNames };
  }

  public async current(at: Date): Promise<CommentAuthor> {
    return (await this.naming(at)).author;
  }
}
