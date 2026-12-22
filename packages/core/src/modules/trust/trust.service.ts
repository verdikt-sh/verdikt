import { Inject, Injectable } from "@nestjs/common";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  TRUSTED_SCRIPT_REPOSITORY,
  type TrustedScriptRepositoryPort,
} from "@repo/core/modules/trust/database/trusted-script/trusted-script.repository.port";
import { FingerprintDomainService } from "@repo/core/modules/trust/domain/services/fingerprint/fingerprint.domain-service";
import {
  type ScriptDiff,
  ScriptDiffDomainService,
} from "@repo/core/modules/trust/domain/services/script-diff/script-diff.domain-service";
import { TrustedScriptAggregate } from "@repo/core/modules/trust/domain/trusted-script/trusted-script.aggregate";
import { TrustedWorkspaceVO } from "@repo/core/modules/trust/domain/trusted-workspace/trusted-workspace.vo";

export type { TrustedWorkspaceVO as TrustedWorkspace };
export type {
  ScriptDiff,
  ScriptDiffChange,
  ScriptDiffLine,
} from "@repo/core/modules/trust/domain/services/script-diff/script-diff.domain-service";

const PERSONAL_LEVEL = "personal";

export interface TrustInput {
  root: string;
  script: string;
  content: string;
}

export interface ApproveTrustInput extends TrustInput {
  fingerprint: string;
}

export type TrustQuestionKind = "first" | "new" | "changed";

export interface TrustQuestion {
  kind: TrustQuestionKind;
  fingerprint: string;
  content: string;
  diff: ScriptDiff | null;
}

export interface TrustedRoot {
  root: string;
  scripts: string[];
}

export interface FrozenTrustInput {
  script: { level: string; root: string; path: string; fingerprint: string };
  content: string;
}

export type FrozenTrustVerdict =
  | { kind: "open" }
  | { kind: "changed" }
  | { kind: "untrusted"; question: TrustQuestion };

export type TrustAnswer =
  | { trusted: TrustedWorkspaceVO; question: null }
  | { trusted: null; question: TrustQuestion };

const KEPT_VERSIONS = 20;

@Injectable()
export class TrustService {
  public constructor(
    @Inject(TRUSTED_SCRIPT_REPOSITORY)
    private readonly versions: TrustedScriptRepositoryPort,
    private readonly fingerprints: FingerprintDomainService,
    private readonly diffs: ScriptDiffDomainService,
    private readonly clock: ClockService,
  ) {}

  public fingerprintOf(content: string): string {
    return this.fingerprints.of(content);
  }

  public diffBetween(before: string, after: string): ScriptDiff {
    return this.diffs.between(before, after);
  }

  public async check(input: TrustInput): Promise<TrustAnswer> {
    const fingerprint = this.fingerprints.of(input.content);
    const known = await this.versions.findByRoot(input.root);
    const same = known.filter((version) => version.script === input.script);
    if (same.some((version) => version.fingerprint === fingerprint)) {
      return {
        trusted: new TrustedWorkspaceVO({ ...input, fingerprint }),
        question: null,
      };
    }
    const [latest] = same;
    return {
      trusted: null,
      question: {
        kind: this.kindOf({ known: known.length, same: same.length }),
        fingerprint,
        content: input.content,
        diff:
          latest === undefined
            ? null
            : this.diffs.between(latest.content, input.content),
      },
    };
  }

  public async frozenVerdict({
    script: { level, root, path, fingerprint },
    content,
  }: FrozenTrustInput): Promise<FrozenTrustVerdict> {
    if (this.fingerprints.of(content) !== fingerprint) {
      return { kind: "changed" };
    }
    const input = { root, script: path, content };
    const answer =
      level === PERSONAL_LEVEL
        ? await this.approve({ ...input, fingerprint })
        : await this.check(input);
    return answer.question === null
      ? { kind: "open" }
      : { kind: "untrusted", question: answer.question };
  }

  public async approve({
    fingerprint: shown,
    ...input
  }: ApproveTrustInput): Promise<TrustAnswer> {
    const fingerprint = this.fingerprints.of(input.content);
    if (fingerprint !== shown) {
      return this.check(input);
    }
    const at = this.clock.now();
    await this.versions.approve(
      TrustedScriptAggregate.approve({
        id: uuidV7(at),
        ...input,
        fingerprint,
        at,
      }),
      KEPT_VERSIONS,
    );
    return {
      trusted: new TrustedWorkspaceVO({ ...input, fingerprint }),
      question: null,
    };
  }

  public async trusted(): Promise<TrustedRoot[]> {
    const scripts = new Map<string, string[]>();
    for (const version of await this.versions.findLatestOfEachScript()) {
      scripts.set(version.root, [
        ...(scripts.get(version.root) ?? []),
        version.script,
      ]);
    }
    return [...scripts].map(([root, names]) => ({ root, scripts: names }));
  }

  public async revoke(root: string): Promise<void> {
    await this.versions.deleteByRoot(root);
  }

  private kindOf({
    known,
    same,
  }: {
    known: number;
    same: number;
  }): TrustQuestionKind {
    if (same > 0) {
      return "changed";
    }
    return known > 0 ? "new" : "first";
  }
}
