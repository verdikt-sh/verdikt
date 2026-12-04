import { Command } from "@nestjs/cqrs";
import type { CreateFlowResponseDto } from "@repo/core/modules/flow/commands/create-flow/create-flow.response.dto";

export class CreateFlowCommand extends Command<CreateFlowResponseDto> {}
