import { Command } from "@nestjs/cqrs";

import type { AcceptLinkResponseDto } from "~/accounts/commands/accept-link/accept-link.response.dto";

export interface AcceptLinkProps {
  token: string;
  email: string | null;
  name: string | null;
  password: string;
  deviceName: string;
  appVersion: string;
}

export class AcceptLinkCommand extends Command<AcceptLinkResponseDto> {
  public constructor(public readonly props: AcceptLinkProps) {
    super();
  }
}
