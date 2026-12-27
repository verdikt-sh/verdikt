import { Query } from "@nestjs/cqrs";
import type { GetCommandLauncherResponseDto } from "@repo/core/modules/command-install/queries/get-command-launcher/get-command-launcher.response.dto";

export class GetCommandLauncherQuery extends Query<GetCommandLauncherResponseDto> {}
