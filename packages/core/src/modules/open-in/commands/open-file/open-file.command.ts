import { Command } from "@nestjs/cqrs";
import type { OpenFileResponseDto } from "@repo/core/modules/open-in/commands/open-file/open-file.response.dto";

export type OpenWith = "editor" | "default-app" | "file-manager";

export interface OpenFileProps {
  taskId: string;
  path: string;
  with: OpenWith | null;
}

export class OpenFileCommand extends Command<OpenFileResponseDto> {
  public constructor(public readonly props: OpenFileProps) {
    super();
  }
}
