import { Command } from "@nestjs/cqrs";

export interface ReportSendingProps {
  memberId: string;
  deviceId: string;
  sends: readonly { kind: string; sends: boolean }[];
}

export class ReportSendingCommand extends Command<void> {
  public constructor(public readonly props: ReportSendingProps) {
    super();
  }
}
