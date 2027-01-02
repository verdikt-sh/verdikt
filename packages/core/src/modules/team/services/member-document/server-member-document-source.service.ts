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
    orgId: string | null,
  ): Promise<Uint8Array | null> {
    if (orgId === null) {
      return null;
    }
    try {
      const read = await this.server.readDocument({ orgId, id: document.id });
      return read?.bytes ?? null;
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
