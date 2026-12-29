import { clockReadVisitors } from "../../kit/clock-reads.js";
import { locateShippedFile } from "./ports-and-libraries.js";

export const onlyAnAdapterReadsTheClock = {
  id: "only-an-adapter-reads-the-clock",
  meta: {
    type: "problem",
    docs: {
      description:
        "Keep `new Date()`, `Date()` and `Date.now()` of the core and the server inside a module's `adapters/`, so that everything else reads the clock a test sets.",
    },
    schema: [],
    messages: {
      read: "{{read}} reads the computer's clock, which no test can set. Inject `ClockService` and call `now()`. A wait or a time limit measures how long something takes: use `performance.now()` (ADR-0022).",
    },
  },
  create(context) {
    const place = locateShippedFile(context.filename);
    if (
      place === null ||
      place.package === "packages/host" ||
      place.folders.includes("adapters") ||
      isEntryFile(place)
    )
      return {};
    return clockReadVisitors((node, read) => {
      context.report({ node, messageId: "read", data: { read } });
    });
  },
};

function isEntryFile({ package: name, folders }) {
  return name === "apps/server" && folders.length === 0;
}
