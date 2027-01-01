import type { FakeConversationShelf } from "@repo/core/modules/server/adapters/server-api/fake-conversation-shelf.fixture";
import {
  refused,
  type Unidentified,
} from "@repo/core/modules/server/adapters/server-api/fake-server-api.constants";
import type { Granted } from "@repo/core/modules/server/adapters/server-api/fake-server-api.types";
import type {
  ConversationChunkContent,
  ConversationCopiesPage,
  ConversationCopiesWindow,
  MovedCopies,
  PutConversationChunkRefusal,
  ReadConversationChunkRefusal,
  ServerAnswer,
  ServerConversationCopiesPort,
  ServerSideFilesPage,
  SessionKey,
  SideFileChunkUpload,
  SideFilesWindow,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";

const PAGE = 2;

export class FakeConversationCopies implements ServerConversationCopiesPort {
  public constructor(
    private readonly shelf: FakeConversationShelf,
    private readonly member: (
      session: SessionKey,
    ) => Promise<Granted | Unidentified>,
  ) {}

  public async list(
    session: SessionKey,
    { sessionIds, cursor }: ConversationCopiesWindow,
  ): Promise<ServerAnswer<ConversationCopiesPage>> {
    const granted = await this.member(session);
    if ("failure" in granted) {
      return granted;
    }
    const left = this.shelf
      .ownOf(granted, sessionIds)
      .filter(({ id }) => cursor === null || id < cursor);
    const copies = left.slice(0, PAGE);
    return {
      ok: true,
      value: {
        copies,
        nextCursor: left.length > PAGE ? (copies.at(-1)?.id ?? null) : null,
      },
    };
  }

  public async readChunk(
    session: SessionKey,
    chunk: { copyId: string; seq: number },
  ): Promise<
    ServerAnswer<ConversationChunkContent, ReadConversationChunkRefusal>
  > {
    const granted = await this.member(session);
    return "failure" in granted ? granted : this.shelf.read(granted, chunk);
  }

  public async appendSide(
    session: SessionKey,
    chunk: SideFileChunkUpload,
  ): Promise<ServerAnswer<null, PutConversationChunkRefusal>> {
    const granted = await this.member(session);
    return "failure" in granted ? granted : this.shelf.putSide(granted, chunk);
  }

  public async listSides(
    session: SessionKey,
    { copyId, cursor }: SideFilesWindow,
  ): Promise<ServerAnswer<ServerSideFilesPage, "copy-gone">> {
    const granted = await this.member(session);
    if ("failure" in granted) {
      return granted;
    }
    const sides = this.shelf.sidesOf(granted, copyId);
    if (sides === null) {
      return refused("copy-gone");
    }
    const left = sides.filter(({ id }) => cursor === null || id > cursor);
    const files = left.slice(0, PAGE);
    return {
      ok: true,
      value: {
        files,
        nextCursor: left.length > PAGE ? (files.at(-1)?.id ?? null) : null,
      },
    };
  }

  public async markMoved(
    session: SessionKey,
    marked: MovedCopies,
  ): Promise<ServerAnswer<string[]>> {
    const granted = await this.member(session);
    return "failure" in granted
      ? granted
      : { ok: true, value: this.shelf.markMoved(granted, marked) };
  }
}
