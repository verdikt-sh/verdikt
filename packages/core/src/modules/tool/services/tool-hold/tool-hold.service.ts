import { Injectable } from "@nestjs/common";
import { ToolHoldDomainService } from "@repo/core/modules/tool/domain/services/tool-hold/tool-hold.domain-service";
import type { HeldVersion } from "@repo/core/modules/tool/domain/tool-call/tool-call.types";
import type { PlacedTool } from "@repo/core/modules/tool/services/tool-catalog/tool-catalog.service";

interface KeptAnswers {
  taskId: string;
  root: string;
  held: HeldVersion | null;
  isAllowed: boolean;
}

function keyOf(taskId: string, { root, tool }: PlacedTool): string {
  return JSON.stringify([taskId, root, tool.name]);
}

function versionOf({ tool: { header } }: PlacedTool): HeldVersion {
  return { secrets: header.secrets, confirm: header.confirm };
}

@Injectable()
export class ToolHoldService {
  private readonly answers = new Map<string, KeptAnswers>();

  public constructor(private readonly rule: ToolHoldDomainService) {}

  public hold(taskId: string, placed: PlacedTool): void {
    this.keep(taskId, { placed, answer: { held: versionOf(placed) } });
  }

  public letGo(taskId: string, placed: PlacedTool): void {
    this.keep(taskId, { placed, answer: { held: null } });
  }

  public heldOf(taskId: string, placed: PlacedTool): HeldVersion | null {
    return this.answers.get(keyOf(taskId, placed))?.held ?? null;
  }

  public covers(taskId: string, placed: PlacedTool): boolean {
    const held = this.heldOf(taskId, placed);
    return held !== null && this.rule.covers(held, versionOf(placed));
  }

  public allowInTask(taskId: string, placed: PlacedTool): void {
    this.keep(taskId, { placed, answer: { isAllowed: true } });
  }

  public isAllowedInTask(taskId: string, placed: PlacedTool): boolean {
    return this.answers.get(keyOf(taskId, placed))?.isAllowed === true;
  }

  public forgetTask(taskId: string): void {
    this.forget((answers) => answers.taskId === taskId);
  }

  public forgetRoot(root: string): void {
    this.forget((answers) => answers.root === root);
  }

  private keep(
    taskId: string,
    {
      placed,
      answer,
    }: {
      placed: PlacedTool;
      answer: Partial<Pick<KeptAnswers, "held" | "isAllowed">>;
    },
  ): void {
    const key = keyOf(taskId, placed);
    const known = this.answers.get(key) ?? { held: null, isAllowed: false };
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
