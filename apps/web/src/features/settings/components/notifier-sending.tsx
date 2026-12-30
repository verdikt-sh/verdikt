import type { Repo } from "@repo/sdk";
import type { NotifierTool } from "@repo/sdk/notification";
import { Link } from "@tanstack/react-router";
import { ChevronDown } from "lucide-react";

import {
  useChangeNotifierTool,
  useMuteRepo,
} from "~/api/notification.mutations";
import { useRepos } from "~/api/repo.queries";
import { useKnownConnections } from "~/api/server.queries";
import { Button, buttonVariants } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { NotifierDetail } from "~/features/settings/components/notifier-status";
import { ReviewToolLink } from "~/features/settings/components/review-tool-link";
import { SettingGroup } from "~/features/settings/components/setting-group";
import {
  SettingChoice,
  SettingLine,
} from "~/features/settings/components/setting-line";
import { useSendTest } from "~/features/settings/hooks/use-send-test";
import { eventGroups } from "~/features/settings/lib/notification-settings";
import {
  awaitsAnswer,
  notifierStateOf,
  takesTests,
} from "~/features/settings/lib/notifier-tool";
import { cn } from "~/lib/cn";
import { formatCount } from "~/lib/format";
import { notifySaveRefused } from "~/lib/notify";
import { THIS_DEVICE } from "~/lib/secret-place";

const SENDS = [
  { value: "always", label: "Always" },
  { value: "away", label: "When I am away" },
] as const;

const NO_REPOS: readonly Repo[] = [];

function notifyRefused(error: unknown): void {
  notifySaveRefused(error);
}

function reposText(
  repos: readonly Repo[],
  mutedRepos: readonly string[],
): string {
  const sending = repos.filter(({ id }) => !mutedRepos.includes(id)).length;
  if (sending === repos.length) return "All repositories";
  return sending === 0
    ? "No repository"
    : `${formatCount(sending)} of ${formatCount(repos.length)}`;
}

function ReposMenu({ tool }: { tool: NotifierTool }) {
  const repos = useRepos().data?.repos ?? NO_REPOS;
  const mute = useMuteRepo(notifyRefused);
  const text = reposText(repos, tool.mutedRepos);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          size="sm"
          variant="outline"
          aria-label={`Repositories: ${text}`}
          disabled={repos.length === 0}
        >
          {text}
          <ChevronDown
            aria-hidden="true"
            className="size-3.5 text-muted-foreground"
          />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        {repos.map(({ id, name }) => (
          <DropdownMenuCheckboxItem
            key={id}
            checked={!tool.mutedRepos.includes(id)}
            onCheckedChange={(isSending) => {
              mute.mutate({
                name: tool.name,
                repoId: id,
                isMuted: !isSending,
              });
            }}
            onSelect={(event) => {
              event.preventDefault();
            }}
          >
            <span className="truncate">{name}</span>
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function TestLine({ tool }: { tool: NotifierTool }) {
  const test = useSendTest(tool);
  const state = notifierStateOf(tool);
  if (!takesTests(state)) {
    return (
      <SettingLine title="Test" detail={<NotifierDetail tool={tool} />}>
        {state === "gone" ? undefined : <ReviewToolLink name={tool.name} />}
      </SettingLine>
    );
  }
  return (
    <SettingLine
      title="Test"
      detail={
        awaitsAnswer(tool)
          ? "Sends a sample approval. Your answer shows here."
          : "Sends a sample approval."
      }
    >
      <Button
        size="sm"
        variant="outline"
        disabled={test.sending}
        onClick={test.send}
      >
        Send a test
      </Button>
    </SettingLine>
  );
}

export function NotifierSending({ tool }: { tool: NotifierTool }) {
  const { connections } = useKnownConnections();
  const change = useChangeNotifierTool(notifyRefused);
  const shown = eventGroups(
    connections !== null && connections.length > 0,
  ).flatMap(({ events }) => events);
  const sent = shown.filter(({ name }) => tool.events.includes(name)).length;
  return (
    <SettingGroup title="Sending">
      <SettingChoice
        title="When"
        detail={`Away means the screen is locked, or nobody touched ${THIS_DEVICE.device} for 5 minutes.`}
        value={tool.sends}
        options={SENDS}
        onValueChange={(sends) => {
          change.mutate({ name: tool.name, settings: { sends } });
        }}
      />
      <SettingLine
        title="Events"
        detail={`${formatCount(sent)} of ${formatCount(shown.length)}.`}
      >
        <Link
          to="/settings/notifications"
          className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
        >
          Choose events
        </Link>
      </SettingLine>
      <SettingLine
        title="Repositories"
        detail="A muted repository still sends what needs you."
      >
        <ReposMenu tool={tool} />
      </SettingLine>
      <TestLine tool={tool} />
    </SettingGroup>
  );
}
