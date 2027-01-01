import { Injectable } from "@nestjs/common";
import type { SecretMask } from "@repo/core/modules/flow-secret/domain/services/secret-mask/secret-mask.domain-service";
import { FlowRunInputsService } from "@repo/core/modules/flow-secret/services/flow-run-inputs/flow-run-inputs.service";
import { SecretMaskService } from "@repo/core/modules/flow-secret/services/secret-mask/secret-mask.service";

export type FleetingSecrets = Pick<
  SecretMask,
  "bytes" | "longestForm" | "spans"
>;

@Injectable()
export class FleetingSecretService {
  public constructor(
    private readonly masks: SecretMaskService,
    private readonly runInputs: FlowRunInputsService,
  ) {}

  public async load(): Promise<void> {
    await this.runInputs.place();
  }

  public async current(): Promise<FleetingSecrets> {
    await this.load();
    return this.known();
  }

  public known(): FleetingSecrets {
    return this.masks.ofFleeting();
  }

  public remember(values: readonly Uint8Array[]): void {
    this.masks.remember(
      values.map((value) => Buffer.from(value).toString("utf8")),
    );
  }
}
