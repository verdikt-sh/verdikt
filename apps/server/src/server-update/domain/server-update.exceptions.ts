import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import {
  SERVER_ERROR_CODES,
  serverUpdateErrors,
} from "@repo/server-contract/errors";

import type { UpdateRefusal } from "~/server-update/domain/server-update.types";

const REFUSAL_CODES = {
  "not-offered": SERVER_ERROR_CODES.SERVER_UPDATE_NOT_OFFERED,
  "version-refused": SERVER_ERROR_CODES.SERVER_UPDATE_VERSION_REFUSED,
  "release-unread": SERVER_ERROR_CODES.SERVER_UPDATE_RELEASE_UNREAD,
  running: SERVER_ERROR_CODES.SERVER_UPDATE_RUNNING,
  "not-allowed": SERVER_ERROR_CODES.SERVER_UPDATE_NOT_ALLOWED,
  pinned: SERVER_ERROR_CODES.SERVER_UPDATE_PINNED,
  "other-image": SERVER_ERROR_CODES.SERVER_UPDATE_OTHER_IMAGE,
  "host-unreachable": SERVER_ERROR_CODES.SERVER_UPDATE_HOST_UNREACHABLE,
} as const satisfies Record<UpdateRefusal, keyof typeof serverUpdateErrors>;

export class ServerUpdateRefusedException extends ExceptionBase {
  public readonly code: string;

  public constructor(refusal: UpdateRefusal) {
    const code = REFUSAL_CODES[refusal];
    super(serverUpdateErrors[code].message);
    this.code = code;
  }
}
