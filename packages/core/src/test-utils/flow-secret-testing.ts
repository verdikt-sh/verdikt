import { SecretMaskDomainService } from "@repo/core/modules/flow-secret/domain/services/secret-mask/secret-mask.domain-service";
import type { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import { SecretMaskService } from "@repo/core/modules/flow-secret/services/secret-mask/secret-mask.service";

export interface PlantedSecret {
  name: string;
  value: string;
}

export function secretMaskOf(
  secrets: readonly PlantedSecret[],
): Pick<FlowSecretService, "maskText" | "logCutAt"> {
  const masks = new SecretMaskService(new SecretMaskDomainService());
  masks.keep({
    secrets: secrets.map(({ name, value }) => ({
      space: null,
      name,
      value,
      flows: null,
      tools: [],
      setAt: new Date(0),
      replacedAt: null,
      usedAt: null,
    })),
    retired: [],
    startedAgainAt: null,
    bySpace: true,
  });
  return {
    maskText: (text) => masks.text(text),
    logCutAt: (text) => masks.cutAt(text),
  };
}
