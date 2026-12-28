import type { RenamedLabel } from "@repo/core/modules/label/domain/label-names/label-names.types";
import type { UsedLabel } from "@repo/core/modules/label/domain/label-set/label-set.types";

export interface ListUsedLabelsResponseDto {
  labels: UsedLabel[];
  renamed: RenamedLabel[];
}
