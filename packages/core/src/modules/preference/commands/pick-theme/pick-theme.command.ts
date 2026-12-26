import { Command } from "@nestjs/cqrs";
import type { ThemeName } from "@repo/core/modules/preference/domain/preference/preference.catalog";

export class PickThemeCommand extends Command<void> {
  public constructor(public readonly props: { theme: ThemeName }) {
    super();
  }
}
