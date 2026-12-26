import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { PickThemeCommand } from "@repo/core/modules/preference/commands/pick-theme/pick-theme.command";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";

@CommandHandler(PickThemeCommand)
@Injectable()
export class PickThemeCommandHandler implements ICommandHandler<PickThemeCommand> {
  public constructor(private readonly preferences: PreferenceService) {}

  public async execute({ props }: PickThemeCommand): Promise<void> {
    await this.preferences.pickTheme(props.theme);
  }
}
