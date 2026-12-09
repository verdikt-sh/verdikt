import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import {
  SERVER_ERROR_CODES,
  skillUsesErrors,
} from "@repo/server-contract/errors";

export class PersonalSkillUseException extends ExceptionBase {
  public readonly code = SERVER_ERROR_CODES.SKILL_USES_PERSONAL;

  public constructor() {
    super(skillUsesErrors[SERVER_ERROR_CODES.SKILL_USES_PERSONAL].message);
  }
}
