import { alert } from "@mdit/plugin-alert";
import { tasklist } from "@mdit/plugin-tasklist";
import markdownIt from "markdown-it";

export function markdownParser(): ReturnType<typeof markdownIt> {
  return markdownIt({ html: false, linkify: false, typographer: false })
    .use(alert)
    .use(tasklist);
}
