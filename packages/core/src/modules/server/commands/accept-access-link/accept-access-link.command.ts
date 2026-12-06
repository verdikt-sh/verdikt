import { Command } from "@nestjs/cqrs";
import type { AcceptAccessLinkResponseDto } from "@repo/core/modules/server/commands/accept-access-link/accept-access-link.response.dto";

export interface AcceptAccessLinkProps {
  email: string | null;
  password: string;
  name: string | null;
}

export class AcceptAccessLinkCommand extends Command<AcceptAccessLinkResponseDto> {
  public constructor(public readonly props: AcceptAccessLinkProps) {
    super();
  }
}
