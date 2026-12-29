import { Command } from "@nestjs/cqrs";
import type { AddNotifierToolResponseDto } from "@repo/core/modules/notification/commands/add-notifier-tool/add-notifier-tool.response.dto";

export interface AddNotifierToolProps {
  name: string;
  fingerprint: string;
}

export class AddNotifierToolCommand extends Command<AddNotifierToolResponseDto> {
  public constructor(public readonly props: AddNotifierToolProps) {
    super();
  }
}
