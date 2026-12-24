import { ValueObject } from "@repo/core/libs/ddd/value-object.base";
import type {
  FlowProblem,
  ScriptPresence,
} from "@repo/core/modules/flow/domain/flow/flow.types";

function plain(text: string): string {
  return text.replaceAll("`", "");
}

function lowerFirst(text: string): string {
  return `${text.charAt(0).toLowerCase()}${text.slice(1)}`;
}

export class FlowProblemVO extends ValueObject<FlowProblem> {
  public static ofReason(reason: string): FlowProblem {
    return { reason, cause: null, place: null, step: null, files: null };
  }

  public static ofStep(reason: string, step: number): FlowProblem {
    return { reason, cause: null, place: null, step, files: null };
  }

  public static unknownKeyReason(key: string, closest: string | null): string {
    return closest === null
      ? `Unknown key \`${key}\`.`
      : `Unknown key \`${key}\`. Did you mean \`${closest}\`?`;
  }

  public static noSkillReason(step: number): string {
    return `Step ${String(step + 1)} has no skill.`;
  }

  public static scriptReason(
    path: string,
    { index, presence }: { index: number; presence: ScriptPresence | null },
  ): string | null {
    const runs = `Step ${String(index + 1)} runs ./${path}`;
    switch (presence) {
      case "file":
        return null;
      case "link":
        return `${runs}, a symbolic link; a run: step runs a regular file.`;
      case "other":
        return `${runs}, which is not a regular file.`;
      case "missing":
      case null:
        break;
    }
    return `${runs}, which does not exist.`;
  }

  public static nameWithSpace(suggested: string): FlowProblem {
    return FlowProblemVO.ofReason(
      `The name has a space and cannot be typed after /. Rename the file, for instance \`${suggested}\`.`,
    );
  }

  public static twoFiles(files: readonly string[]): FlowProblem {
    const [first = "", second = ""] = files;
    return {
      ...FlowProblemVO.ofReason(
        `Both \`${first}\` and \`${second}\` exist. Keep one.`,
      ),
      files: [...files],
    };
  }

  public summary(): string {
    const { reason, place } = this.props;
    return place === null
      ? plain(reason)
      : `Line ${String(place.line)}: ${plain(lowerFirst(reason))}`;
  }

  public fullReason(): string {
    const { reason, cause } = this.props;
    return cause === null ? reason : `${reason.replace(/\.$/u, "")}: ${cause}.`;
  }

  public filesOr(flowFile: string): string[] {
    return this.props.files === null ? [flowFile] : [...this.props.files];
  }

  public isOfFile(): boolean {
    return this.props.step === null;
  }

  protected validate(): void {
    return undefined;
  }
}
