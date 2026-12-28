import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { GetServerQuery } from "@repo/core/modules/server/queries/get-server/get-server.query";
import type {
  GetServerResponseDto,
  ServerConnectionDto,
} from "@repo/core/modules/server/queries/get-server/get-server.response.dto";
import {
  type ServerConnection,
  ServerService,
} from "@repo/core/modules/server/server.service";
import {
  CONVERSATION_DELETION_FEATURE,
  CONVERSATIONS_FEATURE,
  INSIGHTS_MINE_FEATURE,
  MEMBER_NAMES_FEATURE,
} from "@repo/server-contract/protocol";

@QueryHandler(GetServerQuery)
@Injectable()
export class GetServerQueryHandler implements IQueryHandler<GetServerQuery> {
  public constructor(private readonly server: ServerService) {}

  public async execute(_query: GetServerQuery): Promise<GetServerResponseDto> {
    const connections = await this.server.connections();
    return {
      connections: await Promise.all(
        connections.map((connection) => this.connectionOf(connection)),
      ),
      shown: await this.server.shownOrganisation(),
    };
  }

  private async connectionOf({
    orgId,
    session,
    link,
    incompatibility,
  }: ServerConnection): Promise<ServerConnectionDto> {
    const names = await this.server.memberNames(orgId);
    const connection = { orgId, link, incompatibility };
    return {
      orgId,
      organisation: { name: session.organisation },
      server: { origin: session.origin, host: session.host },
      account: {
        email: session.email,
        role: session.role,
        name:
          session.memberId === null ||
          !this.server.offers(orgId, MEMBER_NAMES_FEATURE)
            ? null
            : (names.get(session.memberId) ?? null),
      },
      link,
      incompatibility,
      copiesConversations: this.offers(CONVERSATIONS_FEATURE, connection),
      deletesConversations: this.offers(
        CONVERSATION_DELETION_FEATURE,
        connection,
      ),
      membersReadInsights: this.offers(INSIGHTS_MINE_FEATURE, connection),
    };
  }

  private offers(
    feature: string,
    {
      orgId,
      link,
      incompatibility,
    }: Pick<ServerConnection, "orgId" | "link" | "incompatibility">,
  ): boolean | null {
    if (this.server.offers(orgId, feature)) {
      return true;
    }
    const answered =
      link === "reachable" &&
      incompatibility === null &&
      this.server.releaseOf(orgId) !== null;
    return answered ? false : null;
  }
}
