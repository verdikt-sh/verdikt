import { clockReadVisitors } from "../../kit/clock-reads.js";
import { hasFolder } from "../../kit/paths.js";
import { locateShippedFile } from "./ports-and-libraries.js";

export const onlyAnAdapterReadsTheClock = {
  id: "only-an-adapter-reads-the-clock",
  meta: {
    type: "problem",
    docs: {
      description:
        "Keep the reads of the computer's clock, such as `new Date()` and `Date.now()`, of the core and the server inside a module's `adapters/`, so that everything else reads the clock a test sets.",
    },
    schema: [],
    messages: {
      stored:
        "{{read}} reads the computer's clock inside a repository. The service reads `ClockService` once, before the transaction, and passes the instant down: take it as an argument (ADR-0022).",
      read: "{{read}} reads the computer's clock, which no test can set. Inject `ClockService` and call `now()`. A wait or a time limit measures how long something takes: use `performance.now()` (ADR-0022).",
    },
  },
  create(context) {
    const place = locateShippedFile(context.filename);
    if (
      place === null ||
      place.package === "packages/host" ||
      place.folders.includes("adapters") ||
      isEntryFile(place) ||
      isInDomain(place)
    )
      return {};
    const messageId = place.folders.includes("database") ? "stored" : "read";
    return clockReadVisitors((node, read) => {
      context.report({ node, messageId, data: { read } });
    });
  },
};

function isEntryFile({ package: name, folders }) {
  return name === "apps/server" && folders.length === 0;
}

function isInDomain({ package: name, path }) {
  return (
    name === "packages/core" &&
    (hasFolder(path, "domain") || hasFolder(path, "libs/ddd"))
  );
}
