import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { TrustedScriptAggregate } from "@repo/core/modules/trust/domain/trusted-script/trusted-script.aggregate";

export const TRUSTED_SCRIPT_REPOSITORY = Symbol("TRUSTED_SCRIPT_REPOSITORY");

export interface TrustedScriptRepositoryPort extends RepositoryPort<TrustedScriptAggregate> {
  findByRoot(root: string): Promise<TrustedScriptAggregate[]>;
  findLatestOfEachScript(): Promise<TrustedScriptAggregate[]>;
  approve(
    versions: readonly TrustedScriptAggregate[],
    kept: number,
  ): Promise<void>;
  deleteScripts(root: string, scripts: readonly string[]): Promise<void>;
}
