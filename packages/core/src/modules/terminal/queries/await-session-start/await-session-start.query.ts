import { Query } from "@nestjs/cqrs";
import type { AwaitSessionStartResponseDto } from "@repo/core/modules/terminal/queries/await-session-start/await-session-start.response.dto";

export interface AwaitSessionStartProps {
  sessionId: string;
}

export class AwaitSessionStartQuery extends Query<AwaitSessionStartResponseDto | null> {
  public constructor(public readonly props: AwaitSessionStartProps) {
    super();
  }
}
