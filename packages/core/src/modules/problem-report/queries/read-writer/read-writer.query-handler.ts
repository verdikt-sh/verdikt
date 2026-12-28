import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ProblemReportService } from "@repo/core/modules/problem-report/problem-report.service";
import { ReadWriterQuery } from "@repo/core/modules/problem-report/queries/read-writer/read-writer.query";
import type { ReadWriterResponseDto } from "@repo/core/modules/problem-report/queries/read-writer/read-writer.response.dto";

@QueryHandler(ReadWriterQuery)
@Injectable()
export class ReadWriterQueryHandler implements IQueryHandler<ReadWriterQuery> {
  public constructor(private readonly reports: ProblemReportService) {}

  public async execute(
    _query: ReadWriterQuery,
  ): Promise<ReadWriterResponseDto> {
    return { agent: await this.reports.writerAgent() };
  }
}
