import { Inject, Injectable } from "@nestjs/common";
import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";
import {
  LOAD_UPLOAD_REPOSITORY,
  type LoadUploadRepositoryPort,
} from "@repo/core/modules/load/database/load-upload/load-upload.repository.port";
import type { LoadUploadAggregate } from "@repo/core/modules/load/domain/load-upload/load-upload.aggregate";
import { ServerService } from "@repo/core/modules/server/server.service";

const UNKNOWN = new Date(0);

function oldestOf(uploads: readonly LoadUploadAggregate[]): Date {
  return new Date(Math.min(...uploads.map(({ sent }) => sent.hour.getTime())));
}

@Injectable()
export class UnsentLoadService {
  public constructor(
    @Inject(LOAD_UPLOAD_REPOSITORY)
    private readonly uploads: LoadUploadRepositoryPort,
    private readonly storage: DeviceStorageService,
    private readonly server: ServerService,
  ) {}

  public async oldestHour(): Promise<Date | null> {
    const connections = await this.server.connections();
    const uploads = await this.uploads.findAll();
    const hours = await Promise.all(
      connections.map(({ orgId }) =>
        this.oldestHourFor(
          orgId,
          uploads.filter(({ organisationId }) => organisationId === orgId),
        ),
      ),
    );
    return hours.reduce(
      (oldest, hour) =>
        hour !== null && (oldest === null || hour < oldest) ? hour : oldest,
      null,
    );
  }

  private async oldestHourFor(
    orgId: string,
    uploads: readonly LoadUploadAggregate[],
  ): Promise<Date | null> {
    const { sends, decidedBy } = await this.storage.sendAnswer(orgId, "load");
    if (!sends && decidedBy !== "unreadable") {
      return null;
    }
    const membership = await this.server.membership(orgId);
    const since = await this.storage.sendingSince(orgId, "load");
    if (membership === null || since === null) {
      return uploads.length === 0 ? UNKNOWN : oldestOf(uploads);
    }
    const upload = uploads.find(
      ({ memberId }) => memberId === membership.memberId,
    );
    return upload?.from(since).hour ?? since;
  }
}
