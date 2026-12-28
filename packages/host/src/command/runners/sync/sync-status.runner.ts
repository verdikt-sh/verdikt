import {
  type CommandOutput,
  type CommandPlan,
  type CommandRunner,
  type RunnerInput,
  show,
} from "@repo/host/command/command-plan";
import { quoted } from "@repo/host/command/command-text";
import { merged } from "@repo/host/command/command-watch";
import type { RefusalNotice, SyncStatus, SyncStatusSnapshot } from "@repo/sdk";

function statusText(status: SyncStatus): string {
  if (status.state === "solo") {
    return "Connected to no organization: nothing leaves this device.";
  }
  if (status.state === "uploading") {
    const { tasks, documents, percent } = status;
    return `Sending for the first time, ${String(percent)} %: ${String(tasks.sent)}/${String(tasks.total)} tasks, ${String(documents.sent)}/${String(documents.total)} documents.`;
  }
  if (status.state === "syncing") {
    return "Sending and fetching.";
  }
  if (status.state === "synced") {
    return "Up to date.";
  }
  if (status.state === "offline") {
    return `Offline, ${String(status.waiting)} changes wait. Last up to date: ${status.lastSyncedAt ?? "never"}.`;
  }
  return `Paused, ${String(status.waiting)} changes wait.`;
}

function outputOf({
  status,
  unsent: { count, waiting, trouble },
}: SyncStatusSnapshot): CommandOutput {
  const notSent = trouble ? count + waiting : count;
  const text = statusText(status);
  return {
    data: { ...status, notSent },
    text:
      notSent === 0
        ? text
        : `${text}\n${String(notSent)} not sent. See why: verdikt sync unsent`,
  };
}

interface FollowedSync {
  readonly first: SyncStatusSnapshot;
  readonly changes: AsyncIterable<SyncStatusSnapshot>;
  readonly notices: AsyncIterable<RefusalNotice>;
  readonly organizations: ReadonlyMap<string, string>;
}

function noticeOf(
  { orgId, title, refusals }: RefusalNotice,
  organizations: ReadonlyMap<string, string>,
): CommandOutput {
  const what = title === null ? `${String(refusals)} changes` : quoted(title);
  return {
    data: { refused: { orgId, title, refusals } },
    text: `${organizations.get(orgId) ?? "The organization"} refused ${what}: it belongs to another member, so it stays on this device only.`,
  };
}

async function* outputs({
  first,
  changes,
  notices,
  organizations,
}: FollowedSync): AsyncGenerator<CommandOutput> {
  let shown = outputOf(first);
  yield shown;
  for await (const change of merged<SyncStatusSnapshot | RefusalNotice>([
    changes,
    notices,
  ])) {
    if (!("status" in change)) {
      yield noticeOf(change, organizations);
      continue;
    }
    const next = outputOf(change);
    if (next.text !== shown.text) {
      shown = next;
      yield next;
    }
  }
}

export class SyncStatusRunner implements CommandRunner<"sync status"> {
  public async plan({
    shared,
    at: { host, signal },
  }: RunnerInput<"sync status">): Promise<CommandPlan> {
    const read = await host.sync.status();
    if (!shared.watch) {
      const { data, text } = outputOf(read);
      return show(data, text);
    }
    const [changes, notices, { connections }] = await Promise.all([
      host.sync.watchStatus({ after: read.next }, { signal }),
      host.sync.watchRefusalNotices(undefined, { signal }),
      host.server.get(),
    ]);
    return {
      kind: "watch",
      pieces: outputs({
        first: read,
        changes,
        notices,
        organizations: new Map(
          connections.map(({ orgId, organisation }) => [
            orgId,
            organisation.name,
          ]),
        ),
      }),
    };
  }
}
