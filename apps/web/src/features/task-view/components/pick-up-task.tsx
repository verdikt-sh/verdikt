import { exceptionCodeOf } from "@repo/sdk/electron-client";
import type { ExceptionCode } from "@repo/sdk/exception-codes";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { Check, Copy, Hand, Lock, Plus } from "lucide-react";
import { useId, useState } from "react";

import { useAddRepo } from "~/api/repo.mutations";
import { useRepos } from "~/api/repo.queries";
import { useTaskList } from "~/api/task.queries";
import { usePickUpTask } from "~/api/team.mutations";
import { usePickUpRepo } from "~/api/team.queries";
import { Button } from "~/components/ui/button";
import { Card, CardContent } from "~/components/ui/card";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { useCopied } from "~/hooks/use-copied";
import { writeClipboard } from "~/lib/clipboard";
import { pickUpRepoQuery } from "~/lib/host-queries";
import { messageOf } from "~/lib/messages";
import { notify } from "~/lib/notify";

type PickUpTaskProps = {
  taskId: string;
  title: string;
  repoName: string;
  repoRemote: string | null;
  memberName: string;
  firstName: string;
  disabledReason: string | null;
};

const LABEL = "Pick up";

const REPO_UNKNOWN = "TEAM.PICK_UP_REPO_UNKNOWN" satisfies ExceptionCode;

export function PickUpTask(props: PickUpTaskProps) {
  const { firstName } = props;
  const titleId = useId();
  return (
    <section aria-labelledby={titleId}>
      <Card edge="border">
        <CardContent>
          <div id={titleId} className="text-item-title">
            Pick up {firstName}&apos;s task
          </div>
          <p className="mt-1 text-row-muted">
            Makes the same task yours, in a fresh worktree from the default
            branch. Claude gets {firstName}&apos;s documents as read-only
            copies, kept up to date.
          </p>
          <PickUpAction {...props} />
          <p className="mt-4 flex items-start gap-1.5 border-t pt-3 text-detail-muted">
            <Lock aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
            You only get the documents: {firstName}&apos;s conversations and
            code are never shared.
          </p>
        </CardContent>
      </Card>
    </section>
  );
}

function PickUpAction({
  taskId,
  title,
  repoName,
  repoRemote,
  memberName,
  disabledReason,
}: PickUpTaskProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const tasks = useTaskList();
  const repo = usePickUpRepo(taskId);
  const pickUp = usePickUpTask();
  const addRepo = useAddRepo();
  const [choosing, setChoosing] = useState(false);

  if (tasks.data?.tasks.some(({ id }) => id === taskId) === true) {
    return (
      <Button asChild size="sm" className="mt-3 w-full">
        <Link to="/tasks/$taskId" params={{ taskId }}>
          Open the task
        </Link>
      </Button>
    );
  }
  if (disabledReason !== null) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <Button size="sm" className="mt-3 w-full" aria-disabled={true}>
            <Hand aria-hidden="true" />
            {LABEL}
          </Button>
        </TooltipTrigger>
        <TooltipContent>{disabledReason}</TooltipContent>
      </Tooltip>
    );
  }

  const start = (repoId: string | null) => {
    pickUp.mutate(
      { taskId, repoId, title, memberName, repoName },
      {
        onSuccess: () => {
          void navigate({ to: "/tasks/$taskId", params: { taskId } });
        },
        onError: (error) => {
          const code = exceptionCodeOf(error);
          if (code === REPO_UNKNOWN) {
            setChoosing(true);
            return;
          }
          notify(code ?? "UNEXPECTED");
        },
      },
    );
  };

  const resume = async () => {
    const found = await queryClient
      .query({ ...pickUpRepoQuery(taskId), staleTime: 0 })
      .catch(() => null);
    if (found !== null && found.repo !== null) {
      start(found.repo.id);
    }
  };

  const add = () => {
    addRepo.mutate(undefined, {
      onSuccess: (added) => {
        if (added !== null) {
          void resume();
        }
      },
      onError: (error) => {
        notify(exceptionCodeOf(error) ?? "REPO.NOT_ADDED");
      },
    });
  };

  const matched = repo.data?.repo;
  if (choosing || matched === null) {
    return (
      <RepoChoice
        pending={pickUp.isPending}
        adding={addRepo.isPending}
        remote={repoRemote}
        onChoose={start}
        onAdd={add}
      />
    );
  }
  return (
    <Button
      size="sm"
      className="mt-3 w-full"
      disabled={pickUp.isPending || repo.isPending}
      onClick={() => {
        start(matched?.id ?? null);
      }}
    >
      <Hand aria-hidden="true" />
      {matched === undefined ? LABEL : `${LABEL} in ${matched.name}`}
    </Button>
  );
}

function RepoChoice({
  pending,
  adding,
  remote,
  onChoose,
  onAdd,
}: {
  pending: boolean;
  adding: boolean;
  remote: string | null;
  onChoose: (repoId: string) => void;
  onAdd: () => void;
}) {
  const repos = useRepos();
  const listId = useId();
  const choices = repos.data?.repos ?? [];
  const message = messageOf(REPO_UNKNOWN);
  return (
    <div className="mt-3">
      <p className="text-row-muted">{message.text}</p>
      <p id={listId} className="text-row-muted">
        {message.detail}
      </p>
      <ul aria-labelledby={listId} className="mt-2 flex flex-col gap-1">
        {choices.map((repo) => (
          <li key={repo.id}>
            <Button
              size="sm"
              variant="outline"
              className="w-full justify-start"
              disabled={pending}
              onClick={() => {
                onChoose(repo.id);
              }}
            >
              {repo.name}
            </Button>
          </li>
        ))}
        <li>
          <Button
            size="sm"
            variant="ghost"
            className="w-full justify-start"
            disabled={pending || adding}
            onClick={onAdd}
          >
            <Plus aria-hidden="true" />
            Add a repository…
          </Button>
        </li>
      </ul>
      {remote === null ? null : <CloneCommand remote={remote} />}
    </div>
  );
}

function CloneCommand({ remote }: { remote: string }) {
  const { copied, markCopied } = useCopied();
  const command = `git clone https://${remote}`;
  const copy = async () => {
    if (await writeClipboard({ text: command, html: null })) {
      markCopied();
      notify("TEAM.CLONE_COMMAND_COPIED");
    } else {
      notify("TEAM.CLONE_COMMAND_NOT_COPIED");
    }
  };
  return (
    <div className="mt-3">
      <p className="text-row-muted">
        Not on this device yet? Clone it, then add it:
      </p>
      <Card tone="code" size="snippet" className="mt-1">
        <div className="flex items-center gap-1 py-1 pr-1 pl-2.5">
          <code className="min-w-0 flex-1 truncate font-mono text-detail text-code-foreground">
            {command}
          </code>
          <Button
            variant="ghost"
            size="xs"
            aria-label="Copy the clone command"
            title="Copy the clone command"
            onClick={() => {
              void copy();
            }}
          >
            {copied ? (
              <Check aria-hidden="true" />
            ) : (
              <Copy aria-hidden="true" />
            )}
          </Button>
        </div>
      </Card>
    </div>
  );
}
