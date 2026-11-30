import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { GetServerQuery } from "@repo/core/modules/server/queries/get-server/get-server.query";
import type { GetServerResponseDto } from "@repo/core/modules/server/queries/get-server/get-server.response.dto";
import { ServerService } from "@repo/core/modules/server/server.service";
import { MEMBER_NAMES_FEATURE } from "@repo/server-contract/protocol";

@QueryHandler(GetServerQuery)
@Injectable()
export class GetServerQueryHandler implements IQueryHandler<GetServerQuery> {
  public constructor(private readonly server: ServerService) {}

  public async execute(_query: GetServerQuery): Promise<GetServerResponseDto> {
    const session = await this.server.current();
    const names = await this.server.memberNames();
    return {
      connection:
        session === null
          ? null
          : {
              organisation: { name: session.organisation },
              server: { origin: session.origin, host: session.host },
              account: {
                email: session.email,
                role: session.role,
                name:
                  session.memberId === null ||
                  !this.server.offers(MEMBER_NAMES_FEATURE)
                    ? null
                    : (names.get(session.memberId) ?? null),
              },
              link: this.server.link(),
              incompatibility: await this.server.incompatibility(),
            },
    };
  }
}
