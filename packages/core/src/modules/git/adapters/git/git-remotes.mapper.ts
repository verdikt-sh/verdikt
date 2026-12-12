import {
  lines,
  succeeded,
  text,
  unreadError,
} from "@repo/core/modules/git/adapters/git/git-output.mapper";
import type { RunOutput } from "@repo/core/modules/process/process.service";

const REMOTE_LINE = /^[^\t]*\t(.*) \((?:fetch|push)\)/u;

export function originUrlOf(ran: RunOutput): string | null {
  const url = succeeded(ran) ? text(ran.output) : "";
  return url === "" ? null : url;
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
