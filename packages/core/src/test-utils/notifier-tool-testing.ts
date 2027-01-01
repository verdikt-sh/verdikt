import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { FakeNotifierAdapter } from "@repo/core/modules/notification/adapters/notifier/fake-notifier.adapter";
import type { FakePresenceAdapter } from "@repo/core/modules/notification/adapters/presence/fake-presence.adapter";
import { PRESENCE_PORT } from "@repo/core/modules/notification/adapters/presence/presence.port";
import { NotificationService } from "@repo/core/modules/notification/notification.service";
import type { SentNotificationResponseDto } from "@repo/core/modules/notification/queries/list-sent-notifications/list-sent-notifications.response.dto";
import {
  fakeNotifications,
  notifierOf,
} from "@repo/core/test-utils/notification-testing";
import {
  bootRealTools,
  type RealToolBed,
} from "@repo/core/test-utils/real-tool-testing";
import { vi } from "vitest";

export const PHONE = "phone/notify";

const WAIT = { interval: 10 };

const HEADER = [
  "#!/bin/sh",
  "# Writes to a phone.",
  "# notifier: true",
  "# inputs:",
  "#   title: { type: text, required: true }",
  "#   text: { type: text }",
  "#   event: { type: text }",
  "#   choices: { type: text, many: true }",
  "#   can_reply: { type: switch }",
  "# outputs: [choice, reply]",
];

const SENDS = [
  'waits=""',
  'call="$HOME/call.$$"',
  ': > "$call"',
  'for word in "$@"; do',
  '  printf "%s\\n" "$word" >> "$call"',
  '  case "$word" in --choices|--can_reply) waits=yes ;; esac',
  "done",
  'printf -- "--\\n" >> "$call"',
  'cat "$call" >> "$HOME/sent.txt"',
  '[ -z "$waits" ] && echo "{}" && exit 0',
  'while [ ! -f "$HOME/answer.json" ]; do sleep 0.02; done',
  'cat "$HOME/answer.json"',
];

const FAILS = ['echo "the phone is off" >&2', "exit 1"];

export interface NotifierToolBed extends RealToolBed {
  notifications: NotificationService;
  notifier: FakeNotifierAdapter;
  presence: FakePresenceAdapter;
  add: (name?: string) => Promise<void>;
  putPhone: (options?: { name?: string; fails?: boolean }) => Promise<void>;
  brings: (answer: { choice?: string; reply?: string }) => Promise<void>;
  received: () => Promise<string[][]>;
  waitsFor: (count: number) => Promise<string[][]>;
  sent: (name?: string) => Promise<SentNotificationResponseDto[]>;
  ends: (
    outcome: SentNotificationResponseDto["outcome"],
    name?: string,
  ) => Promise<SentNotificationResponseDto>;
}

export async function bootNotifierTools(top: string): Promise<NotifierToolBed> {
  const bed = await bootRealTools({ top, imports: [fakeNotifications()] });
  const notifications = bed.module.get(NotificationService);
  const home = join(top, "home");

  const received = async (): Promise<string[][]> => {
    const text = await readFile(join(home, "sent.txt"), "utf8").catch(() => "");
    return text
      .split("--\n")
      .slice(0, -1)
      .map((call) => call.trimEnd().split("\n"));
  };
  const sent = (name = PHONE): Promise<SentNotificationResponseDto[]> =>
    notifications.sentTo(name);

  return {
    ...bed,
    notifications,
    notifier: notifierOf(bed.module),
    presence: bed.module.get<symbol, FakePresenceAdapter>(PRESENCE_PORT),
    putPhone: async ({ name = PHONE, fails = false } = {}) => {
      await bed.put(
        `home/.verdikt/tools/${name}.sh`,
        [...HEADER, ...(fails ? FAILS : SENDS), ""].join("\n"),
      );
    },
    add: async (name = PHONE) => {
      const { offered } = await notifications.places();
      const found = offered.find((tool) => tool.name === name);
      if (found === undefined) {
        throw new Error(`${name} is not offered`);
      }
      await notifications.addTool({ name, fingerprint: found.fingerprint });
    },
    brings: async (answer) => {
      const draft = join(home, "answer.draft");
      await writeFile(draft, JSON.stringify(answer));
      await rename(draft, join(home, "answer.json"));
    },
    received,
    waitsFor: (count) =>
      vi.waitFor(async () => {
        const calls = await received();
        if (calls.length !== count) {
          throw new Error(`${calls.length} notifications, not ${count}`);
        }
        return calls;
      }, WAIT),
    sent,
    ends: (outcome, name = PHONE) =>
      vi.waitFor(async () => {
        const [last = null] = await sent(name);
        if (last?.outcome !== outcome) {
          throw new Error(
            `${String(last?.outcome)}, not ${outcome}: ${String(last?.failure)}`,
          );
        }
        return last;
      }, WAIT),
  };
}
