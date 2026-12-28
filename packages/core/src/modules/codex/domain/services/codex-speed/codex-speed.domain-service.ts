import { Injectable } from "@nestjs/common";
import {
  CODEX_FAST_TIER,
  CODEX_STANDARD_TIER,
  codexTierOf,
} from "@repo/core/modules/codex/domain/codex-speed/codex-speed.catalog";
import type {
  CodexModelTiers,
  CodexOwnSpeed,
  CodexSpeedChoice,
} from "@repo/core/modules/codex/domain/codex-speed/codex-speed.types";

export interface CodexSpeedInput extends CodexSpeedChoice {
  own: CodexOwnSpeed | null;
  listed: readonly CodexModelTiers[] | null;
}

@Injectable()
export class CodexSpeedDomainService {
  public isFastModel({ tiers }: CodexModelTiers): boolean {
    return tiers.includes(CODEX_FAST_TIER);
  }

  public tierOf({
    model,
    fastMode,
    own,
    listed,
  }: CodexSpeedInput): string | null {
    const models = this.modelsOf(model ?? own?.model ?? null, listed);
    if (models.length === 0) {
      return null;
    }
    if (model !== null && fastMode !== null) {
      return fastMode && models.every((row) => this.isFastModel(row))
        ? CODEX_FAST_TIER
        : CODEX_STANDARD_TIER;
    }
    return own === null ? null : this.ownTierOf(own, models);
  }

  private modelsOf(
    model: string | null,
    listed: readonly CodexModelTiers[] | null,
  ): readonly CodexModelTiers[] {
    return (listed ?? []).filter(
      ({ slug }) => model === null || slug === model,
    );
  }

  private ownTierOf(
    { serviceTier }: CodexOwnSpeed,
    models: readonly CodexModelTiers[],
  ): string | null {
    if (serviceTier === null) {
      return models.every(({ defaultTier }) => defaultTier === null)
        ? CODEX_STANDARD_TIER
        : null;
    }
    const tier = codexTierOf(serviceTier);
    if (
      tier === CODEX_STANDARD_TIER ||
      models.every(({ tiers }) => !tiers.includes(tier))
    ) {
      return CODEX_STANDARD_TIER;
    }
    return models.every(({ tiers }) => tiers.includes(tier)) ? tier : null;
  }
}
