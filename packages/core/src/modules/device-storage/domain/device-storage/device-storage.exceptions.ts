import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";

export class DeviceStorageNotAvailableException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.DEVICE_STORAGE_NOT_AVAILABLE;
}

export class StorageChoicesUnreadableException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.DEVICE_STORAGE_CHOICES_UNREADABLE;
}

export class RulePatternRefusedException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.DEVICE_STORAGE_PATTERN_REFUSED;
}

export class CustomRuleTakenException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.DEVICE_STORAGE_RULE_TAKEN;
}

export class CustomRuleGoneException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.DEVICE_STORAGE_RULE_GONE;
}

export class PendingRemovalGoneException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.DEVICE_STORAGE_REMOVAL_GONE;
}

export class SendRuleChangedException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.SENDING_RULE_CHANGED;
}

export class SendRuleRefusedException extends ExceptionBase {
  public readonly code = EXCEPTION_CODES.SENDING_RULE_REFUSED;
}
