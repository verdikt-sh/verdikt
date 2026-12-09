import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { SignOutDeviceCommand } from "@repo/core/modules/server/commands/sign-out-device/sign-out-device.command";
import { ServerService } from "@repo/core/modules/server/server.service";

@CommandHandler(SignOutDeviceCommand)
@Injectable()
export class SignOutDeviceCommandHandler implements ICommandHandler<SignOutDeviceCommand> {
  public constructor(private readonly server: ServerService) {}

  public async execute({ props }: SignOutDeviceCommand): Promise<void> {
    await this.server.signOutDevice(props);
  }
}
