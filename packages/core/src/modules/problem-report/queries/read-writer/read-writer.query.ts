import { Query } from "@nestjs/cqrs";
import type { ReadWriterResponseDto } from "@repo/core/modules/problem-report/queries/read-writer/read-writer.response.dto";

export class ReadWriterQuery extends Query<ReadWriterResponseDto> {}
