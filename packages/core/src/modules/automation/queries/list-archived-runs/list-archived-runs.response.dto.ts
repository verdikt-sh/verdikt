import type { OccurrenceResponseDto } from "@repo/core/modules/automation/queries/list-occurrences/list-occurrences.response.dto";

export interface ArchivedRunResponseDto {
  occurrence: OccurrenceResponseDto;
  documentCount: number | null;
}
