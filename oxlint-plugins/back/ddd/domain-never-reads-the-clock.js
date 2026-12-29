import { clockReadVisitors } from "../../kit/clock-reads.js";
import { hasFolder } from "../../kit/paths.js";

export const domainNeverReadsTheClock = {
  id: "domain-never-reads-the-clock",
  meta: {
    type: "problem",
    docs: {
      description:
        "Keep new Date() and Date.now() out of the DDD base classes and the domain folders, which receive the instant instead.",
    },
    schema: [],
  },
  create(context) {
    if (!readsNoClock(context.filename)) return {};
    return clockReadVisitors((node, read) => {
      context.report({ node, message: explainClockRead(read) });
    });
  },
};

function readsNoClock(filename) {
  return (
    typeof filename === "string" &&
    (hasFolder(filename, "domain") || hasFolder(filename, "libs/ddd"))
  );
}

function explainClockRead(read) {
  return (
    `${read} reads the clock inside the domain. ` +
    "The dates a sync compares field by field must all come from one clock that a test can set. " +
    "Take the instant as an argument, `at: Date`, and let the command that calls you read it from ClockService."
  );
}
