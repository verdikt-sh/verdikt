import { Inject, Injectable } from "@nestjs/common";
import { inTime } from "@repo/core/libs/async/in-time";
import {
  FLOW_DISK_PORT,
  type FlowDiskPort,
} from "@repo/core/modules/flow/adapters/flow-disk/flow-disk.port";
import type { ExpandedLaunch } from "@repo/core/modules/flow/domain/flow/expanded-launch.types";
import type { FlowOrigin } from "@repo/core/modules/flow/domain/flow/flow-origin.types";
import {
  FLOWS_FOLDER,
  PERSONAL_FLOWS_SHOWN,
  PROJECT_FLOWS_SHOWN,
} from "@repo/core/modules/flow/domain/flow/flow.catalog";
import { FlowScriptsNotTrustedException } from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import type {
  Flow,
  FlowLaunch,
  SnapshotStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { LaunchTools } from "@repo/core/modules/flow/domain/flow/launch-tools.types";
import type {
  FlowTrustQuestion,
  FlowTrustReason,
  LaunchTrust,
  LaunchTrusts,
  ShownFlowTrust,
} from "@repo/core/modules/flow/domain/flow/tool-trust.types";
import { FlowToolTrustDomainService } from "@repo/core/modules/flow/domain/services/flow-tool-trust/flow-tool-trust.domain-service";
import { FlowEntryService } from "@repo/core/modules/flow/services/flow-entry/flow-entry.service";
import { FlowLocalChangesService } from "@repo/core/modules/flow/services/flow-local-changes/flow-local-changes.service";
import type { LaunchableFlows } from "@repo/core/modules/flow/services/launchable-flows/launchable-flows.service";
import { TaskScriptsService } from "@repo/core/modules/flow/services/task-scripts/task-scripts.service";
import {
  type RepoBase,
  RepoService,
} from "@repo/core/modules/repo/repo.service";
import {
  AUTHORS_WAIT_MS,
  type OfferedTool,
  ToolService,
} from "@repo/core/modules/tool/tool.service";
import {
  type ScriptDiff,
  TrustService,
} from "@repo/core/modules/trust/trust.service";

export interface LaunchTrustInput {
  flow: Flow;
  listed: LaunchableFlows;
  launch: ExpandedLaunch;
  used: LaunchTools | null;
  repoId: string;
  taskId: string | null;
}

export interface StartFlowTrust extends Omit<FlowTrustQuestion, "before"> {
  diff: ScriptDiff | null;
}

interface TrustPlace {
  root: string;
  branch: string | null;
  base: RepoBase | null;
  tools: OfferedTool[];
  checked: string[];
  differing: OfferedTool[];
  untrusted: OfferedTool[];
  otherSteps: SnapshotStep[];
}

interface TrustingFlow {
  flow: Flow;
  origin: FlowOrigin;
  text: string;
  steps: readonly SnapshotStep[];
}

interface BaseFile {
  text: string | null;
  trusts: boolean;
}

@Injectable()
export class FlowToolTrustService {
  public constructor(
    @Inject(FLOW_DISK_PORT) private readonly disk: FlowDiskPort,
    private readonly repos: RepoService,
    private readonly tools: ToolService,
    private readonly trust: TrustService,
    private readonly taskScripts: TaskScriptsService,
    private readonly files: FlowLocalChangesService,
    private readonly entries: FlowEntryService,
    private readonly rules: FlowToolTrustDomainService,
  ) {}

  public async launched(input: LaunchTrustInput): Promise<LaunchTrusts> {
    const { launch, used } = input;
    const { ref } = launch;
    const { steps } = launch.flow;
    const trusting = this.trustingIn(input);
    if (trusting.length === 0) {
      return { flows: [], asked: used, offered: used };
    }
    const place = await this.placeOf(input, trusting);
    if (place === null) {
      return { flows: [], asked: used, offered: used };
    }
    return this.rules.trustsOf({
      ref,
      steps,
      used,
      place: { root: place.root, branch: place.branch },
      flows: await Promise.all(trusting.map((one) => this.trustOf(one, place))),
    });
  }

  public questionsIn({ trusts }: FlowLaunch): StartFlowTrust[] {
    return trusts.flows.flatMap(({ question }) => {
      if (question === null) {
        return [];
      }
      const { before, ...shown } = question;
      return [
        {
          ...shown,
          diff:
            before === null
              ? null
              : this.trust.diffBetween(before, question.content),
        },
      ];
    });
  }

  public settled(
    launch: FlowLaunch,
    askToolsOf: readonly string[],
  ): FlowLaunch {
    const open = this.questionsIn(launch).filter(
      ({ flow }) => !askToolsOf.includes(flow),
    );
    if (open.length > 0) {
      throw new FlowScriptsNotTrustedException(
        "a flow that trusts its tools is not approved",
        { metadata: { flows: open.map(({ flow }) => flow) } },
      );
    }
    const { ref, flow: snapshot, trusts } = launch;
    return {
      ...launch,
      flow: this.rules.settled({ ref, snapshot, trusts, askToolsOf }),
    };
  }

  public async approve(
    { trusts }: FlowLaunch,
    shown: readonly ShownFlowTrust[],
  ): Promise<number> {
    const accepted = trusts.flows.filter(({ question }) =>
      shown.some(
        ({ flow, fingerprint }) =>
          question?.flow === flow && question.fingerprint === fingerprint,
      ),
    );
    await this.trust.approveAll(accepted.flatMap(({ approvals }) => approvals));
    return accepted.length;
  }

  private trustingIn({
    flow,
    listed: { flows, origins },
    launch,
  }: LaunchTrustInput): TrustingFlow[] {
    const byId = new Map(
      [...flows, flow].map((one) => [this.entries.idOf(one.ref), one]),
    );
    const played = new Map(
      this.rules
        .playedIn({ ref: launch.ref, steps: launch.flow.steps })
        .map(({ ref, steps }) => [this.entries.idOf(ref), steps]),
    );
    return [...played].flatMap(([id, steps]) => {
      const found = byId.get(id) ?? null;
      const origin = origins.get(id) ?? null;
      const text = found?.definition?.trustTools?.text ?? null;
      return found === null || origin === null || text === null
        ? []
        : [{ flow: found, origin, text, steps }];
    });
  }

  private async placeOf(
    { listed: { startRef }, launch, used, repoId, taskId }: LaunchTrustInput,
    trusting: readonly TrustingFlow[],
  ): Promise<TrustPlace | null> {
    const [{ root }, task] = await Promise.all([
      this.repos.get(repoId),
      taskId === null ? null : this.taskScripts.of(taskId),
    ]);
    const base = await this.repos.base({ root });
    const folder = task?.worktree ?? (launch.onCheckout ? root : null);
    const [here, atBase, branch] = await Promise.all([
      this.toolsAt({ root, folder, startRef }),
      base === null ? [] : this.tools.projectAt({ root, commit: base.commit }),
      folder === null
        ? this.repos.startNameOf({ root, ref: startRef })
        : this.repos.currentBranch({ root: folder }),
    ]);
    if (here === null) {
      return null;
    }
    const tools = this.tools.merged([
      here,
      (used?.tools ?? []).filter(({ level }) => level === "project"),
    ]);
    const known = new Set(
      atBase
        .filter(({ at }) => at.commit !== null)
        .map((tool) => this.rules.versionOf(tool)),
    );
    const untrusted = await this.tools.untrustedIn({ root, tools });
    const trustingIds = new Set(
      trusting.map(({ flow }) => this.entries.idOf(flow.ref)),
    );
    return {
      root,
      branch,
      base,
      tools,
      checked: [
        ...new Set([
          ...known,
          ...tools.map((tool) => this.rules.versionOf(tool)),
        ]),
      ],
      differing: untrusted.filter(
        (tool) => !known.has(this.rules.versionOf(tool)),
      ),
      untrusted,
      otherSteps: this.rules
        .playedIn({ ref: launch.ref, steps: launch.flow.steps })
        .filter(({ ref }) => !trustingIds.has(this.entries.idOf(ref)))
        .flatMap((played) => played.steps),
    };
  }

  private async toolsAt({
    root,
    folder,
    startRef,
  }: {
    root: string;
    folder: string | null;
    startRef: string | null;
  }): Promise<OfferedTool[] | null> {
    if (folder !== null) {
      return this.tools.projectAt({ root: folder, commit: null });
    }
    const start = await this.repos.startAt({ root, ref: startRef });
    const commit = start?.commit ?? (await this.repos.headOf(root));
    return commit === null ? null : this.tools.committedAt({ root, commit });
  }

  private async trustOf(
    { flow, origin, text, steps }: TrustingFlow,
    place: TrustPlace,
  ): Promise<LaunchTrust> {
    const { ref } = flow;
    const isProject = ref.level === "project";
    const file = {
      root: isProject ? place.root : this.disk.home(),
      script: this.rules.keyOf(ref),
      content: text,
      fingerprint: this.trust.fingerprintOf(text),
    };
    const [atBase, isAccepted, differing] = await Promise.all([
      isProject ? this.atBase(flow, place) : { text: null, trusts: false },
      this.isAccepted(file),
      this.notAccepted(flow, place),
    ]);
    const counts = atBase.trusts || isAccepted;
    const accepted = place.differing.filter(
      (tool) => !differing.includes(tool),
    );
    const trust = {
      ref,
      root: place.root,
      confirms: Object.fromEntries(
        place.tools.map(({ name, read, problem }) => [
          name,
          problem === null ? read.header.confirm : "always",
        ]),
      ),
      checked: place.checked,
      yeses: [
        ...(atBase.trusts ? [] : [file]),
        ...accepted.map((tool) => this.approvalOf(flow, { tool, place })),
      ].map(({ root, script, fingerprint }) => ({ root, script, fingerprint })),
      differing,
      accepted,
      approvals: [
        ...(counts ? [] : [file]),
        ...differing.map((tool) => this.approvalOf(flow, { tool, place })),
      ],
    };
    if (counts && differing.length === 0) {
      return { ...trust, question: null };
    }
    const reason = this.reasonOf(flow, { origin, counts });
    const before = isProject
      ? atBase.text
      : await this.trust.latestOf({ root: file.root, script: file.script });
    const path = `${FLOWS_FOLDER}/${flow.file}`;
    const change = isProject
      ? await inTime(
          this.repos.lastChangeOf({
            root: origin.dir,
            commit: origin.commit,
            path,
          }),
          AUTHORS_WAIT_MS,
        )
      : null;
    return {
      ...trust,
      question: {
        flow: ref.name,
        level: ref.level,
        path: `${isProject ? PROJECT_FLOWS_SHOWN : PERSONAL_FLOWS_SHOWN}${flow.file}`,
        reason,
        branch: reason === "local" ? null : place.branch,
        base: place.base?.ref ?? null,
        content: text,
        before: before === text ? null : before,
        changedBy: change?.author ?? null,
        changedAt: change?.at ?? null,
        tools: place.untrusted
          .filter(
            (tool) =>
              (differing.includes(tool) || this.rules.isUsedIn(steps, tool)) &&
              !this.rules.isUsedIn(place.otherSteps, tool),
          )
          .map(({ name }) => name)
          .toSorted(),
        fingerprint: this.trust.fingerprintOf(
          JSON.stringify([
            file.script,
            text,
            differing.map((tool) => this.rules.versionOf(tool)).toSorted(),
          ]),
        ),
      },
    };
  }

  private reasonOf(
    { ref }: Flow,
    { origin, counts }: { origin: FlowOrigin; counts: boolean },
  ): FlowTrustReason {
    if (counts) {
      return "tools";
    }
    if (ref.level !== "project") {
      return "personal";
    }
    return origin.source?.kind === "working-tree" ? "local" : "branch";
  }

  private async atBase(
    { file }: Flow,
    { root, base }: TrustPlace,
  ): Promise<BaseFile> {
    const text =
      base === null
        ? null
        : await this.files.baseText({
            root,
            commit: base.commit,
            path: `${FLOWS_FOLDER}/${file}`,
          });
    const read = text === null ? null : this.disk.parsed({ file, text });
    return {
      text,
      trusts: (read?.definition?.trustTools ?? null) !== null,
    };
  }

  private async isAccepted({
    root,
    script,
    fingerprint,
  }: LaunchTrust["approvals"][number]): Promise<boolean> {
    const states = await this.trust.statesOf({
      root,
      scripts: [{ script, fingerprint }],
    });
    return states.get(script) === "trusted";
  }

  private async notAccepted(
    flow: Flow,
    place: TrustPlace,
  ): Promise<OfferedTool[]> {
    const states = await this.trust.statesOf({
      root: place.root,
      scripts: place.differing.map((tool) =>
        this.approvalOf(flow, { tool, place }),
      ),
    });
    return place.differing.filter(
      ({ name }) =>
        states.get(this.rules.toolKeyOf(flow.ref, name)) !== "trusted",
    );
  }

  private approvalOf(
    { ref }: Flow,
    { tool, place }: { tool: OfferedTool; place: TrustPlace },
  ): LaunchTrust["approvals"][number] {
    const content = this.rules.versionOf(tool);
    return {
      root: place.root,
      script: this.rules.toolKeyOf(ref, tool.name),
      content,
      fingerprint: this.trust.fingerprintOf(content),
    };
  }
}
