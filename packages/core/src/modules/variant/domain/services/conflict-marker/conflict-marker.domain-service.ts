import { Injectable } from "@nestjs/common";

const CONFLICT_MARKER = "<<<<<<<";

@Injectable()
export class ConflictMarkerDomainService {
  public hunksIn(bytes: Uint8Array | null): number {
    return bytes === null
      ? 0
      : new TextDecoder()
          .decode(bytes)
          .split("\n")
          .filter((line) => line.startsWith(CONFLICT_MARKER)).length;
  }
}
