import { Command } from "@nestjs/cqrs";

import type { StoreLoadHoursResponseDto } from "~/load/commands/store-load-hours/store-load-hours.response.dto";
import type { MemberLoadHour } from "~/load/database/member-load-hour.repository.port";

export type SentLoadHour = Omit<
  MemberLoadHour,
  "memberId" | "deviceId" | "createdAt"
>;

export interface StoreLoadHoursProps {
  memberId: string;
  deviceId: string;
  hours: SentLoadHour[];
}

export class StoreLoadHoursCommand extends Command<StoreLoadHoursResponseDto> {
  public constructor(public readonly props: StoreLoadHoursProps) {
    super();
  }
}
