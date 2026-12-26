import {
  lines,
  succeeded,
  text,
  unreadError,
} from "@repo/core/modules/git/adapters/git/git-output.mapper";
import type { GitBranchRef } from "@repo/core/modules/git/adapters/git/git.port";
import type { RunOutput } from "@repo/core/modules/process/process.service";

export const REMOTES_PREFIX = "refs/remotes/";
const HEADS_PREFIX = "refs/heads/";
const REMOTE_LINE = /^[^\t]*\t(.*) \((?:fetch|push)\)/u;

export function originUrlOf(ran: RunOutput): string | null {
  const url = succeeded(ran) ? text(ran.output) : "";
  return url === "" ? null : url;
}

export function shortNameOf(ref: string): string {
  return ref.startsWith(REMOTES_PREFIX)
    ? ref.slice(REMOTES_PREFIX.length)
    : ref.slice(HEADS_PREFIX.length);
}

export function branchRefOf(line: string): GitBranchRef[] {
  const [ref = "", pointsAt = ""] = line.split("\t");
  const remote = ref.startsWith(REMOTES_PREFIX);
  return remote && pointsAt !== ""
    ? []
    : [{ ref, name: shortNameOf(ref), place: remote ? "remote" : "local" }];
}

export function branchRefsOf(branch: string, remotes: string[]): string[] {
  const remote = remotes.map((name) => `refs/remotes/${name}/${branch}`);
  return [`refs/heads/${branch}`, ...remote];
}

export function remoteUrlsOf(ran: RunOutput): string[] {
  if (!succeeded(ran)) {
    throw unreadError("git could not read the remotes", ran);
  }
  const urls = lines(ran).flatMap((line) => REMOTE_LINE.exec(line)?.[1] ?? []);
  return [...new Set(urls)];
}
