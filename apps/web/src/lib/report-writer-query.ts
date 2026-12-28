import { orpc } from "~/lib/host";

export function reportWriterQuery() {
  return orpc.problemReport.writer.queryOptions();
}
