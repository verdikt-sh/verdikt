import { readFileSync, writeFileSync } from "node:fs";

import { mergeUpdateFeeds } from "./lib/update-feed.js";

const [output, ...inputs] = process.argv.slice(2);
if (output === undefined || inputs.length === 0) {
  throw new Error("usage: merge-update-feed <output> <feed>...");
}
writeFileSync(
  output,
  mergeUpdateFeeds(inputs.map((input) => readFileSync(input, "utf8"))),
);
console.log(`merged ${String(inputs.length)} feeds into ${output}`);
