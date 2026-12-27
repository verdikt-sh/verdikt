import { Command } from "@nestjs/cqrs";
import type { ShowToolFileResponseDto } from "@repo/core/modules/tool/commands/show-tool-file/show-tool-file.response.dto";

export interface ShowToolFileProps {
  repoId: string | null;
  name: string;
  file: string;
  with: "editor" | "file-manager";
}

export class ShowToolFileCommand extends Command<ShowToolFileResponseDto> {
  public constructor(public readonly props: ShowToolFileProps) {
    super();
  }
}
