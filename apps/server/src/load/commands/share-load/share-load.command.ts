import { Command } from "@nestjs/cqrs";

export interface ShareLoadProps {
  memberId: string;
  deviceId: string;
  shares: boolean;
}

export class ShareLoadCommand extends Command<void> {
  public constructor(public readonly props: ShareLoadProps) {
    super();
  }
}
