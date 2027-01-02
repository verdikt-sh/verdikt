import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import {
  sendingErrors,
  SERVER_ERROR_CODES,
} from "@repo/server-contract/errors";

export class SendRulesChangedException extends ExceptionBase {
  public readonly code = SERVER_ERROR_CODES.SENDING_RULE_CHANGED;

  public constructor() {
    super(sendingErrors[SERVER_ERROR_CODES.SENDING_RULE_CHANGED].message);
  }
}

export class SendRuleRefusedException extends ExceptionBase {
  public readonly code = SERVER_ERROR_CODES.SENDING_RULE_REFUSED;

  public constructor() {
    super(sendingErrors[SERVER_ERROR_CODES.SENDING_RULE_REFUSED].message);
  }
}
