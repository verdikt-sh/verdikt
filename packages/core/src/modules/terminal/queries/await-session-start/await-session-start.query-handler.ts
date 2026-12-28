import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { AwaitSessionStartQuery } from "@repo/core/modules/terminal/queries/await-session-start/await-session-start.query";
import type { AwaitSessionStartResponseDto } from "@repo/core/modules/terminal/queries/await-session-start/await-session-start.response.dto";
import { DetachedStartService } from "@repo/core/modules/terminal/services/detached-start/detached-start.service";

@QueryHandler(AwaitSessionStartQuery)
@Injectable()
export class AwaitSessionStartQueryHandler implements IQueryHandler<AwaitSessionStartQuery> {
  public constructor(private readonly starts: DetachedStartService) {}

  public async execute({
    props,
  }: AwaitSessionStartQuery): Promise<AwaitSessionStartResponseDto | null> {
    const outcome = await this.starts.settled(props.sessionId);
    return outcome === null
      ? null
      : {
          kind: outcome.kind,
          code: outcome.kind === "failed" ? outcome.code : null,
        };
  }
}
