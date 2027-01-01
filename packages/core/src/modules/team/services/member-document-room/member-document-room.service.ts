import { Injectable } from "@nestjs/common";
import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";
import { MEMBER_DOCUMENTS_KIND } from "@repo/core/modules/team/services/member-document-rules/member-document-rules.service";

@Injectable()
export class MemberDocumentRoomService {
  #measuredAt: number | null = null;
  #takenSince = 0;

  public constructor(private readonly storage: DeviceStorageService) {}

  public async measured(): Promise<void> {
    if ((await this.storage.roomLeft(MEMBER_DOCUMENTS_KIND)) !== null) {
      await this.storage.measured();
    }
  }

  public async fits(size: number): Promise<boolean> {
    return size <= (await this.left());
  }

  public async take(size: number): Promise<boolean> {
    if (size > (await this.left())) {
      return false;
    }
    this.#takenSince += size;
    return true;
  }

  public giveBack(size: number): void {
    this.#takenSince = Math.max(0, this.#takenSince - size);
  }

  private async left(): Promise<number> {
    if (!(await this.storage.keepsMore())) {
      return 0;
    }
    const room = await this.storage.roomLeft(MEMBER_DOCUMENTS_KIND);
    if (room === null) {
      return Number.POSITIVE_INFINITY;
    }
    if (room.measuredAt !== this.#measuredAt) {
      this.#measuredAt = room.measuredAt;
      this.#takenSince = 0;
    }
    return room.bytes - this.#takenSince;
  }
}
