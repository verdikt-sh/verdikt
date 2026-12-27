import type { OccurrenceResponseDto } from "@repo/core/modules/automation/queries/list-occurrences/list-occurrences.response.dto";
import type {
  StartQuestion,
  StartTools,
} from "@repo/core/modules/flow/flow.service";

export interface OccurrenceDetailResponseDto extends OccurrenceResponseDto {
  questions: readonly StartQuestion[];
  tools: StartTools["questions"];
}
