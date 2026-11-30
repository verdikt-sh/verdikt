import { Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { documentPathRefusal } from "@repo/server-contract/document-path";

const PROBE = "probe.md";

export interface LockedCopiesPaths {
  folder: string;
  paths: readonly string[];
}

@Injectable()
export class LockedCopiesPathDomainService {
  public refuseOutsideTheFolder({ folder, paths }: LockedCopiesPaths): void {
    if (
      folder.includes("/") ||
      documentPathRefusal(`${folder}/${PROBE}`) !== null
    ) {
      throw new ArgumentInvalidException(
        "the folder of the locked copies is not one segment",
      );
    }
    for (const path of paths) {
      const refusal = documentPathRefusal(`${folder}/${path}`);
      if (refusal !== null) {
        throw new ArgumentInvalidException(
          `the path of a locked copy is refused: ${refusal}`,
        );
      }
    }
  }
}
