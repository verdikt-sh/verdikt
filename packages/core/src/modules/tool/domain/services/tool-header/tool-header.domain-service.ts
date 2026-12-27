import { Injectable } from "@nestjs/common";
import { ToolCommentDomainService } from "@repo/core/modules/tool/domain/services/tool-comment/tool-comment.domain-service";
import { ToolValuesDomainService } from "@repo/core/modules/tool/domain/services/tool-values/tool-values.domain-service";
import type {
  HeaderProblem,
  ToolHeader,
} from "@repo/core/modules/tool/domain/tool/tool.types";

@Injectable()
export class ToolHeaderDomainService {
  public constructor(
    private readonly comments: ToolCommentDomainService,
    private readonly values: ToolValuesDomainService,
  ) {}

  public read(source: string): ToolHeader {
    const comment = this.comments.read(source);
    const { values, problems } = this.values.read(comment.yaml);
    const problem = this.firstOf([...comment.problems, ...problems]);
    return {
      ...values,
      description: comment.description,
      confirm:
        problem !== null && values.confirm === "none"
          ? "always"
          : values.confirm,
      problem,
    };
  }

  private firstOf(problems: readonly HeaderProblem[]): HeaderProblem | null {
    return problems.toSorted((a, b) => a.line - b.line)[0] ?? null;
  }
}
