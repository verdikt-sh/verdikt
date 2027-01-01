import { Command } from "@nestjs/cqrs";
import type { ClearCachesResponseDto } from "@repo/core/modules/device-storage/commands/clear-caches/clear-caches.response.dto";

export class ClearCachesCommand extends Command<ClearCachesResponseDto> {}
