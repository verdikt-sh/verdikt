import { Inject, Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";

import { StoreLoadHoursCommand } from "~/load/commands/store-load-hours/store-load-hours.command";
import type { StoreLoadHoursResponseDto } from "~/load/commands/store-load-hours/store-load-hours.response.dto";
import {
  MEMBER_LOAD_HOUR_REPOSITORY,
  type MemberLoadHourRepositoryPort,
} from "~/load/database/member-load-hour.repository.port";
import { StorageService } from "~/storage/storage.service";

@CommandHandler(StoreLoadHoursCommand)
@Injectable()
export class StoreLoadHoursCommandHandler implements ICommandHandler<StoreLoadHoursCommand> {
  public constructor(
    @Inject(MEMBER_LOAD_HOUR_REPOSITORY)
    private readonly hours: MemberLoadHourRepositoryPort,
    private readonly clock: ClockService,
    @Inject(StorageService)
    private readonly storage: Pick<StorageService, "keeps">,
  ) {}

  public async execute({
    props,
  }: StoreLoadHoursCommand): Promise<StoreLoadHoursResponseDto> {
    if (!(await this.storage.keeps("load"))) {
      return { stored: 0 };
    }
    const createdAt = this.clock.now();
    const stored = await this.hours.insertMany(
      props.hours
        .filter(({ subject }) => subject !== "repo")
        .map((hour) => ({
          ...hour,
          memberId: props.memberId,
          deviceId: props.deviceId,
          createdAt,
        })),
    );
    return { stored };
  }
}
