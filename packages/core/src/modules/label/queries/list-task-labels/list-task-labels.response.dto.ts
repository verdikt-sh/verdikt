import type { LabelledTaskView } from "@repo/core/modules/label/services/label-read/label-read.service";

export interface ListTaskLabelsResponseDto {
  tasks: LabelledTaskView[];
}
