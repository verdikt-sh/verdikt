import {
  ServerSessionEndedException,
  ServerUnreachableException,
} from "@repo/core/modules/server/domain/server/server.exceptions";
import type { ServerService } from "@repo/core/modules/server/server.service";
import type { MemberDocumentFacts } from "@repo/core/modules/team/domain/board/board.types";
import { MemberDocumentUnavailableException } from "@repo/core/modules/team/domain/member-document/member-document.exceptions";
import type { MemberDocumentSourcePort } from "@repo/core/modules/team/services/member-document/member-document-source.port";

export class ServerMemberDocumentSourceService implements MemberDocumentSourcePort {
  public constructor(private readonly server: ServerService) {}

  public async fetch(
    document: MemberDocumentFacts,
  ): Promise<Uint8Array | null> {
    try {
      for (const { orgId } of await this.server.connections()) {
        const read = await this.server.readDocument({ orgId, id: document.id });
        if (read !== null) {
          return read.bytes;
        }
      }
      return null;
    } catch (error) {
      if (
        error instanceof ServerUnreachableException ||
        error instanceof ServerSessionEndedException
      ) {
        throw new MemberDocumentUnavailableException(
          "The member document is not cached and the server cannot be read",
          { cause: error },
        );
      }
      throw error;
    }
  }
}
