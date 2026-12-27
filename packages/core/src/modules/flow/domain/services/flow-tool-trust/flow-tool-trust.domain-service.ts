import { Injectable } from "@nestjs/common";
import type {
  FlowRef,
  FlowSnapshot,
  SnapshotStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { LaunchTools } from "@repo/core/modules/flow/domain/flow/launch-tools.types";
import type {
  LaunchTrust,
  LaunchTrusts,
  ToolTrust,
  ToolTrustRules,
  TrustYes,
} from "@repo/core/modules/flow/domain/flow/tool-trust.types";
import { isNamedBy } from "@repo/core/modules/flow/domain/services/tool-step/tool-step.domain-service";
import type { OfferedTool } from "@repo/core/modules/tool/domain/tool/tool.types";

const KEY_PREFIX = "flow:";
const TOOL_KEY = "/tool:";

const NO_TRUST: ToolTrustRules = { flowTrusts: false, confirmAtStart: "none" };

export interface TrustedFlowName {
  level: string;
  name: string;
}

export interface SnapshotOfRun {
  ref: FlowRef;
  snapshot: FlowSnapshot;
}

export interface FlowWithTrust {
  ref: FlowRef;
  trust: ToolTrust;
}

interface PlayedFlow {
  ref: FlowRef;
  steps: readonly SnapshotStep[];
}

export interface TrustsInput {
  ref: FlowRef;
  steps: readonly SnapshotStep[];
  used: LaunchTools | null;
  flows: LaunchTrust[];
  place: Pick<LaunchTools, "root" | "branch">;
}

export interface ComparedInput {
  tools: readonly OfferedTool[];
  yesOf: (ref: FlowRef, tool: OfferedTool) => TrustYes | null;
}

export interface SettledInput {
  ref: FlowRef;
  snapshot: FlowSnapshot;
  trusts: LaunchTrusts;
  askToolsOf: readonly string[];
}

function isSame(one: FlowRef, other: FlowRef): boolean {
  return (
    one.level === other.level &&
    one.repoPath === other.repoPath &&
    one.name === other.name
  );
}

function byName(tools: readonly OfferedTool[]): OfferedTool[] {
  return [...new Map(tools.map((tool) => [tool.name, tool])).values()];
}

@Injectable()
export class FlowToolTrustDomainService {
  public keyOf({ level, name }: Omit<FlowRef, "repoPath">): string {
    return `${KEY_PREFIX}${level}/${name}`;
  }

  public toolKeyOf(ref: Omit<FlowRef, "repoPath">, tool: string): string {
    return `${this.keyOf(ref)}${TOOL_KEY}${tool}`;
  }

  public flowOf(key: string): TrustedFlowName | null {
    if (!key.startsWith(KEY_PREFIX)) {
      return null;
    }
    const [flow = ""] = key.slice(KEY_PREFIX.length).split(TOOL_KEY);
    const slash = flow.indexOf("/");
    return { level: flow.slice(0, slash), name: flow.slice(slash + 1) };
  }

  public versionOf({
    name,
    fingerprint,
  }: Pick<OfferedTool, "name" | "fingerprint">): string {
    return `${name} ${fingerprint}`;
  }

  public trustOf(
    { ref, snapshot }: SnapshotOfRun,
    played: FlowRef,
  ): ToolTrust | null {
    if (isSame(ref, played)) {
      return snapshot.toolTrust;
    }
    const step = snapshot.steps.find(
      (one) => one.kind === "flow" && isSame(one.flow.ref, played),
    );
    return step?.kind === "flow" ? step.flow.toolTrust : null;
  }

  public compared(
    { ref, snapshot }: SnapshotOfRun,
    { tools, yesOf }: ComparedInput,
  ): FlowSnapshot {
    return this.withTrusts({ ref, snapshot }, (played) => {
      const trust = this.trustOf({ ref, snapshot }, played);
      if (trust === null) {
        return null;
      }
      const unseen = tools
        .filter((tool) => !trust.checked.includes(this.versionOf(tool)))
        .map((tool) => ({ name: tool.name, yes: yesOf(played, tool) }));
      return {
        ...trust,
        yeses: [...trust.yeses, ...unseen.flatMap(({ yes }) => yes ?? [])],
        asks: [
          ...new Set([
            ...(trust.asks ?? []),
            ...unseen.flatMap(({ name, yes }) => (yes === null ? [name] : [])),
          ]),
        ],
      };
    });
  }

  public trustsIn({ ref, snapshot }: SnapshotOfRun): FlowWithTrust[] {
    return this.playedIn({ ref, steps: snapshot.steps }).flatMap((played) => {
      const trust = this.trustOf({ ref, snapshot }, played.ref);
      return trust === null ? [] : [{ ref: played.ref, trust }];
    });
  }

  public unchecked({ ref, snapshot }: SnapshotOfRun): FlowSnapshot {
    return this.withTrusts({ ref, snapshot }, (played) => {
      const trust = this.trustOf({ ref, snapshot }, played);
      return trust === null ? null : { ...trust, asks: null };
    });
  }

  public playedIn(played: PlayedFlow): PlayedFlow[] {
    return [
      {
        ref: played.ref,
        steps: played.steps.filter(({ kind }) => kind !== "flow"),
      },
      ...played.steps.flatMap((step) =>
        step.kind === "flow"
          ? [{ ref: step.flow.ref, steps: step.flow.steps }]
          : [],
      ),
    ];
  }

  public isUsedIn(
    steps: readonly SnapshotStep[],
    tool: Pick<OfferedTool, "name">,
  ): boolean {
    return steps.some((step) => {
      if (step.kind === "tool") {
        return step.tool.name === tool.name;
      }
      return (
        step.kind === "skill" &&
        step.tools.some(({ name }) => isNamedBy(tool, name))
      );
    });
  }

  public trustsOf({
    ref,
    steps,
    used,
    flows,
    place,
  }: TrustsInput): LaunchTrusts {
    if (flows.length === 0) {
      return { flows, asked: used, offered: used };
    }
    const open = flows.filter(({ question }) => question !== null);
    const asking = this.playedIn({ ref, steps }).filter(
      (played) =>
        !flows.some(
          (trust) => trust.question === null && isSame(trust.ref, played.ref),
        ),
    );
    const tools = used?.tools ?? [];
    const differing = open.flatMap((trust) => trust.differing);
    const unreadable = differing
      .filter(({ problem }) => problem !== null)
      .map(({ name }) => name);
    const askedOf = (asked: readonly OfferedTool[]): LaunchTools | null =>
      asked.length === 0
        ? null
        : {
            ...place,
            tools: byName(asked),
            unreadable,
            needed: (used?.needed ?? []).filter((name) =>
              asked.some((tool) => tool.name === name),
            ),
          };
    return {
      flows,
      asked: askedOf([
        ...differing,
        ...tools.filter((tool) =>
          asking.some((played) => this.isUsedIn(played.steps, tool)),
        ),
      ]),
      offered: askedOf([
        ...flows.flatMap((trust) => [...trust.differing, ...trust.accepted]),
        ...tools,
      ]),
    };
  }

  public settled({
    ref,
    snapshot,
    trusts: { flows },
    askToolsOf,
  }: SettledInput): FlowSnapshot {
    const trustOf = (played: FlowRef): ToolTrust | null => {
      const trust =
        flows.find(
          (one) =>
            one.question === null &&
            !askToolsOf.includes(one.ref.name) &&
            isSame(one.ref, played),
        ) ?? null;
      return trust === null
        ? null
        : {
            root: trust.root,
            confirms: trust.confirms,
            checked: trust.checked,
            yeses: trust.yeses,
            asks: null,
          };
    };
    return this.withTrusts({ ref, snapshot }, trustOf);
  }

  public rulesOf(trust: ToolTrust | null, tool: string): ToolTrustRules {
    return trust === null || trust.asks === null || trust.asks.includes(tool)
      ? NO_TRUST
      : {
          flowTrusts: true,
          confirmAtStart: Object.hasOwn(trust.confirms, tool)
            ? (trust.confirms[tool] ?? "none")
            : "none",
        };
  }

  private withTrusts(
    { ref, snapshot }: SnapshotOfRun,
    trustOf: (played: FlowRef) => ToolTrust | null,
  ): FlowSnapshot {
    return {
      ...snapshot,
      toolTrust: trustOf(ref),
      steps: snapshot.steps.map((step) =>
        step.kind === "flow"
          ? {
              ...step,
              flow: { ...step.flow, toolTrust: trustOf(step.flow.ref) },
            }
          : step,
      ),
    };
  }
}
