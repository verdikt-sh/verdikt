import { Inject, Injectable } from "@nestjs/common";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  TRUSTED_SCRIPT_REPOSITORY,
  type TrustedScriptRepositoryPort,
} from "@repo/core/modules/trust/database/trusted-script/trusted-script.repository.port";
import { ApprovedTextDomainService } from "@repo/core/modules/trust/domain/services/approved-text/approved-text.domain-service";
import { FingerprintDomainService } from "@repo/core/modules/trust/domain/services/fingerprint/fingerprint.domain-service";
import {
  type ScriptDiff,
  ScriptDiffDomainService,
} from "@repo/core/modules/trust/domain/services/script-diff/script-diff.domain-service";
import { TrustedScriptAggregate } from "@repo/core/modules/trust/domain/trusted-script/trusted-script.aggregate";
import { trustedNameOf } from "@repo/core/modules/trust/domain/trusted-script/worktree-script.catalog";
import { TrustedWorkspaceVO } from "@repo/core/modules/trust/domain/trusted-workspace/trusted-workspace.vo";
import {
  type TrustedFingerprint,
  TrustedFingerprintService,
} from "@repo/core/modules/trust/services/trusted-fingerprint/trusted-fingerprint.service";

export type { TrustedWorkspaceVO as TrustedWorkspace };
export { LAUNCH_SCRIPT_PATH } from "@repo/core/modules/trust/domain/trusted-script/worktree-script.catalog";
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
  secrets?: readonly string[];
}

export interface TrustAllInput {
  root: string;
  scripts: readonly Omit<TrustInput, "root">[];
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
  secrets?: readonly string[];
}

export type FrozenTrustVerdict =
  | { kind: "open" }
  | { kind: "changed" }
  | { kind: "untrusted"; question: TrustQuestion };

export type TrustAnswer =
  | { trusted: TrustedWorkspaceVO; question: null }
  | { trusted: null; question: TrustQuestion };

export type TrustState = "trusted" | "new" | "changed";

export interface TrustStatesInput {
  root: string;
  scripts: readonly TrustedFingerprint[];
}

const KEPT_VERSIONS = 20;

@Injectable()
export class TrustService {
  public constructor(
    @Inject(TRUSTED_SCRIPT_REPOSITORY)
    private readonly versions: TrustedScriptRepositoryPort,
    private readonly fingerprints: FingerprintDomainService,
    private readonly texts: ApprovedTextDomainService,
    private readonly diffs: ScriptDiffDomainService,
    private readonly approved: TrustedFingerprintService,
    private readonly clock: ClockService,
  ) {}

  public fingerprintOf(content: string): string {
    return this.fingerprints.of(content);
  }

  public diffBetween(before: string, after: string): ScriptDiff {
    return this.diffs.between(before, after);
  }

  public approvalFingerprintOf({
    content,
    secrets = [],
  }: Pick<TrustInput, "content" | "secrets">): string {
    return this.fingerprints.of(this.texts.of({ content, secrets }));
  }

  public async check({ root, ...asked }: TrustInput): Promise<TrustAnswer> {
    return this.answerFor(await this.versions.findByRoot(root), {
      root,
      ...asked,
    });
  }

  public async checkAll({
    root,
    scripts,
  }: TrustAllInput): Promise<TrustAnswer[]> {
    if (scripts.length === 0) {
      return [];
    }
    const known = await this.versions.findByRoot(root);
    return scripts.map((asked) => this.answerFor(known, { root, ...asked }));
  }

  public async latestOf({
    root,
    script,
  }: Omit<TrustInput, "content">): Promise<string | null> {
    const name = trustedNameOf(script);
    const [latest] = (await this.versions.findByRoot(root))
      .filter((version) => trustedNameOf(version.script) === name)
      .toSorted(
        (left, right) => right.updatedAt.getTime() - left.updatedAt.getTime(),
      );
    return latest?.content ?? null;
  }

  public async statesOf({
    root,
    scripts,
  }: TrustStatesInput): Promise<Map<string, TrustState>> {
    const known = Map.groupBy(await this.approved.ofRoot(root), ({ script }) =>
      trustedNameOf(script),
    );
    return new Map(
      scripts.map(({ script, fingerprint }) => {
        const versions = known.get(trustedNameOf(script)) ?? [];
        if (versions.length === 0) {
          return [script, "new"];
        }
        return [
          script,
          versions.some((version) => version.fingerprint === fingerprint)
            ? "trusted"
            : "changed",
        ];
      }),
    );
  }

  public async frozenVerdict({
    script: { level, root, path, fingerprint },
    content,
    secrets = [],
  }: FrozenTrustInput): Promise<FrozenTrustVerdict> {
    if (this.fingerprints.of(content) !== fingerprint) {
      return { kind: "changed" };
    }
    const input = { root, script: path, content, secrets };
    const answer =
      level === PERSONAL_LEVEL
        ? await this.approve({
            ...input,
            fingerprint: this.approvalFingerprintOf(input),
          })
        : await this.check(input);
    return answer.question === null
      ? { kind: "open" }
      : { kind: "untrusted", question: answer.question };
  }

  public async approve({
    fingerprint: shown,
    ...asked
  }: ApproveTrustInput): Promise<TrustAnswer> {
    const { root, content, secrets = [] } = asked;
    const script = trustedNameOf(asked.script);
    const text = this.texts.of({ content, secrets });
    const fingerprint = this.fingerprints.of(text);
    if (fingerprint !== shown) {
      return this.check(asked);
    }
    const at = this.clock.now();
    await this.versions.approve(
      [
        TrustedScriptAggregate.approve({
          id: uuidV7(at),
          root,
          script,
          content: text,
          fingerprint,
          at,
        }),
      ],
      KEPT_VERSIONS,
    );
    return {
      trusted: new TrustedWorkspaceVO({ root, script, content, fingerprint }),
      question: null,
    };
  }

  public async approveAll(shown: readonly ApproveTrustInput[]): Promise<void> {
    const at = this.clock.now();
    const versions = shown
      .filter(
        ({ content, fingerprint }) =>
          this.fingerprints.of(content) === fingerprint,
      )
      .map(({ script, ...version }) =>
        TrustedScriptAggregate.approve({
          id: uuidV7(at),
          ...version,
          script: trustedNameOf(script),
          at,
        }),
      );
    await this.versions.approve(versions, KEPT_VERSIONS);
  }

  public async trusted(): Promise<TrustedRoot[]> {
    const scripts = new Map<string, Set<string>>();
    for (const version of await this.versions.findLatestOfEachScript()) {
      const names = scripts.get(version.root) ?? new Set();
      scripts.set(version.root, names.add(trustedNameOf(version.script)));
    }
    return [...scripts].map(([root, names]) => ({ root, scripts: [...names] }));
  }

  public async revoke(
    root: string,
    concerns: (script: string) => boolean = () => true,
  ): Promise<void> {
    const versions = await this.versions.findByRoot(root);
    const scripts = versions
      .map(({ script }) => script)
      .filter((script) => concerns(trustedNameOf(script)));
    await this.versions.deleteScripts(root, [...new Set(scripts)]);
  }

  private answerFor(
    known: readonly TrustedScriptAggregate[],
    { root, content, secrets = [], ...asked }: TrustInput,
  ): TrustAnswer {
    const script = trustedNameOf(asked.script);
    const text = this.texts.of({ content, secrets });
    const fingerprint = this.fingerprints.of(text);
    const same = known
      .filter((version) => trustedNameOf(version.script) === script)
      .toSorted(
        (left, right) => right.updatedAt.getTime() - left.updatedAt.getTime(),
      );
    if (same.some((version) => version.fingerprint === fingerprint)) {
      return {
        trusted: new TrustedWorkspaceVO({ root, script, content, fingerprint }),
        question: null,
      };
    }
    const [latest] = same;
    return {
      trusted: null,
      question: {
        kind: this.kindOf({ known: known.length, same: same.length }),
        fingerprint,
        content: text,
        diff:
          latest === undefined
            ? null
            : this.diffs.between(latest.content, text),
      },
    };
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
