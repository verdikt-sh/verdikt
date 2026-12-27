import { Injectable } from "@nestjs/common";
import { ToolHoldDomainService } from "@repo/core/modules/tool/domain/services/tool-hold/tool-hold.domain-service";
import type { HeldVersion } from "@repo/core/modules/tool/domain/tool-call/tool-call.types";
import type { ToolHeader } from "@repo/core/modules/tool/domain/tool/tool.types";

export interface HeldTool {
  root: string;
  tool: { name: string; header: Pick<ToolHeader, "secrets" | "confirm"> };
}

interface KeptAnswers {
  taskId: string;
  root: string;
  held: HeldVersion | null;
  heldForPerson: HeldVersion | null;
  isAllowed: boolean;
}

function keyOf(taskId: string, { root, tool }: HeldTool): string {
  return JSON.stringify([taskId, root, tool.name]);
}

function versionOf({ tool: { header } }: HeldTool): HeldVersion {
  return { secrets: header.secrets, confirm: header.confirm };
}

@Injectable()
export class ToolHoldService {
  private readonly answers = new Map<string, KeptAnswers>();

  public constructor(private readonly rule: ToolHoldDomainService) {}

  public hold(taskId: string, placed: HeldTool): void {
    this.keep(taskId, { placed, answer: { held: versionOf(placed) } });
  }

  public holdForPerson(taskId: string, placed: HeldTool): void {
    this.keep(taskId, { placed, answer: { heldForPerson: versionOf(placed) } });
  }

  public letGo(taskId: string, placed: HeldTool): void {
    this.keep(taskId, { placed, answer: { held: null, heldForPerson: null } });
  }

  public heldOf(taskId: string, placed: HeldTool): HeldVersion | null {
    return this.answers.get(keyOf(taskId, placed))?.held ?? null;
  }

  public covers(taskId: string, placed: HeldTool): boolean {
    return this.isCovered(this.heldOf(taskId, placed), placed);
  }

  public coversPerson(taskId: string, placed: HeldTool): boolean {
    const answers = this.answers.get(keyOf(taskId, placed));
    return (
      this.isCovered(answers?.heldForPerson ?? null, placed) ||
      this.isCovered(answers?.held ?? null, placed)
    );
  }

  public allowInTask(taskId: string, placed: HeldTool): void {
    this.keep(taskId, { placed, answer: { isAllowed: true } });
  }

  public isAllowedInTask(taskId: string, placed: HeldTool): boolean {
    return this.answers.get(keyOf(taskId, placed))?.isAllowed === true;
  }

  public forgetTask(taskId: string): void {
    this.forget((answers) => answers.taskId === taskId);
  }

  public forgetRoot(root: string): void {
    this.forget((answers) => answers.root === root);
  }

  private isCovered(held: HeldVersion | null, placed: HeldTool): boolean {
    return held !== null && this.rule.covers(held, versionOf(placed));
  }

  private keep(
    taskId: string,
    {
      placed,
      answer,
    }: {
      placed: HeldTool;
      answer: Partial<
        Pick<KeptAnswers, "held" | "heldForPerson" | "isAllowed">
      >;
    },
  ): void {
    const key = keyOf(taskId, placed);
    const known = this.answers.get(key) ?? {
      held: null,
      heldForPerson: null,
      isAllowed: false,
    };
    this.answers.set(key, { ...known, ...answer, taskId, root: placed.root });
  }

  private forget(concerns: (answers: KeptAnswers) => boolean): void {
    for (const [key, answers] of this.answers) {
      if (concerns(answers)) {
        this.answers.delete(key);
      }
    }
  }
}
