import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";
import type { StartServerUpdateRefusal } from "@repo/core/modules/server/domain/server/server-update.types";
import { ServerNotAllowedException } from "@repo/core/modules/server/domain/server/server.exceptions";

type UpdateRefusal = Exclude<StartServerUpdateRefusal, "forbidden">;

const REFUSALS = {
  "not-offered": {
    code: EXCEPTION_CODES.SERVER_UPDATE_NOT_OFFERED,
    message: "This server cannot update itself, update it by hand",
  },
  "version-refused": {
    code: EXCEPTION_CODES.SERVER_UPDATE_VERSION_REFUSED,
    message: "The server refused this version",
  },
  running: {
    code: EXCEPTION_CODES.SERVER_UPDATE_RUNNING,
    message: "The server is already being updated",
  },
  "not-allowed": {
    code: EXCEPTION_CODES.SERVER_UPDATE_NOT_ALLOWED,
    message: "What runs the server does not let it update itself",
  },
  pinned: {
    code: EXCEPTION_CODES.SERVER_UPDATE_PINNED,
    message: "The traffic of the server is held on one revision",
  },
  "other-image": {
    code: EXCEPTION_CODES.SERVER_UPDATE_OTHER_IMAGE,
    message: "The server does not run the published image",
  },
  "release-unread": {
    code: EXCEPTION_CODES.SERVER_UPDATE_RELEASE_UNREAD,
    message: "The server could not check that this release is still published",
  },
  "host-unreachable": {
    code: EXCEPTION_CODES.SERVER_UPDATE_HOST_UNREACHABLE,
    message: "What runs the server did not answer",
  },
} as const satisfies Record<UpdateRefusal, { code: string; message: string }>;

export class ServerUpdateRefusedException extends ExceptionBase {
  public readonly code: string;

  public constructor(refusal: UpdateRefusal) {
    super(REFUSALS[refusal].message);
    this.code = REFUSALS[refusal].code;
  }
}

function refused(refusal: UpdateRefusal): () => ExceptionBase {
  return () => new ServerUpdateRefusedException(refusal);
}

export const UPDATE_REFUSALS: Record<
  StartServerUpdateRefusal,
  () => ExceptionBase
> = {
  forbidden: () =>
    new ServerNotAllowedException("The server no longer allows this"),
  "not-offered": refused("not-offered"),
  "version-refused": refused("version-refused"),
  running: refused("running"),
  "not-allowed": refused("not-allowed"),
  pinned: refused("pinned"),
  "other-image": refused("other-image"),
  "host-unreachable": refused("host-unreachable"),
  "release-unread": refused("release-unread"),
};
