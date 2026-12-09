import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { SkillUseUploadAggregate } from "@repo/core/modules/skill-use/domain/skill-use-upload/skill-use-upload.aggregate";

export const SKILL_USE_UPLOAD_REPOSITORY = Symbol(
  "SKILL_USE_UPLOAD_REPOSITORY",
);

export interface SkillUseUploadRepositoryPort extends RepositoryPort<SkillUseUploadAggregate> {}
