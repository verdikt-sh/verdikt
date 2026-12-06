import { Command } from "@nestjs/cqrs";

export interface RevokeAccessLinkProps {
  orgId: string;
  linkId: string;
}

export class RevokeAccessLinkCommand extends Command<void> {
  public constructor(public readonly props: RevokeAccessLinkProps) {
    super();
  }
}
