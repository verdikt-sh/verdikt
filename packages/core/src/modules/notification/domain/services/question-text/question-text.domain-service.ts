import { Injectable } from "@nestjs/common";

export const CANNOT_UNDO = "This cannot be undone.";

export interface CommandQuestionDetail {
  details: readonly string[];
  cannotUndo: boolean;
  lasting: string | null;
}

export interface ToolConfirmDetail {
  given: {
    values: Readonly<Record<string, readonly string[]>>;
    arguments: readonly string[];
  };
  defaults: readonly string[];
}

@Injectable()
export class QuestionTextDomainService {
  public ofCommand(
    request: string,
    { details, cannotUndo, lasting }: CommandQuestionDetail,
  ): string {
    return [
      request,
      ...details,
      ...(cannotUndo ? [lasting ?? CANNOT_UNDO] : []),
    ].join("\n");
  }

  public ofTool(
    request: string,
    { given, defaults }: ToolConfirmDetail,
  ): string {
    const values = Object.entries<readonly string[]>({
      ...given.values,
      ...(given.arguments.length > 0 ? { arguments: given.arguments } : {}),
    });
    return [
      request,
      ...values.map(
        ([name, value]) =>
          `${name}: ${value.join(", ")}${defaults.includes(name) ? " (default)" : ""}`,
      ),
    ].join("\n");
  }
}
