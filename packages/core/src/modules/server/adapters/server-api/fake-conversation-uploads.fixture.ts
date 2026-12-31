import type { FakeConversationShelf } from "@repo/core/modules/server/adapters/server-api/fake-conversation-shelf.fixture";
import type { Unidentified } from "@repo/core/modules/server/adapters/server-api/fake-server-api.constants";
import type { Granted } from "@repo/core/modules/server/adapters/server-api/fake-server-api.types";
import type {
  ConversationChunkUpload,
  DeleteConversationCopiesRefusal,
  PutConversationChunkRefusal,
  ServerAnswer,
  ServerConversationUploadsPort,
  SessionKey,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";

export class FakeConversationUploads implements ServerConversationUploadsPort {
  public constructor(
    private readonly shelf: FakeConversationShelf,
    private readonly member: (
      session: SessionKey,
    ) => Promise<Granted | Unidentified>,
  ) {}

  public async putChunk(
    session: SessionKey,
    chunk: ConversationChunkUpload,
  ): Promise<ServerAnswer<null, PutConversationChunkRefusal>> {
    const granted = await this.member(session);
    return "failure" in granted ? granted : this.shelf.put(granted, chunk);
  }

  public async deleteCopies(
    session: SessionKey,
    taskId: string,
  ): Promise<ServerAnswer<null, DeleteConversationCopiesRefusal>> {
    const granted = await this.member(session);
    if ("failure" in granted) {
      return granted;
    }
    this.shelf.deleteOf(granted, taskId);
    return { ok: true, value: null };
  }
}
