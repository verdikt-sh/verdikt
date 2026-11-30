import { exceptionCodeOf } from "@repo/sdk/electron-client";
import type { ExceptionCode } from "@repo/sdk/exception-codes";
import { Link, useNavigate } from "@tanstack/react-router";
import { Hand, Lock } from "lucide-react";
import { useId, useState } from "react";

import { useRepos } from "~/api/repo.queries";
import { useTaskList } from "~/api/task.queries";
import { usePickUpTask } from "~/api/team.mutations";
import { Button } from "~/components/ui/button";
import { Card, CardContent } from "~/components/ui/card";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { messageOf } from "~/lib/messages";
import { notify } from "~/lib/notify";

type PickUpTaskProps = {
  taskId: string;
  title: string;
  repoName: string;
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
  memberName,
  disabledReason,
}: PickUpTaskProps) {
  const navigate = useNavigate();
  const tasks = useTaskList();
  const pickUp = usePickUpTask();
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

  if (choosing) {
    return <RepoChoice pending={pickUp.isPending} onChoose={start} />;
  }
  return (
    <Button
      size="sm"
      className="mt-3 w-full"
      disabled={pickUp.isPending}
      onClick={() => {
        start(null);
      }}
    >
      <Hand aria-hidden="true" />
      {LABEL}
    </Button>
  );
}

function RepoChoice({
  pending,
  onChoose,
}: {
  pending: boolean;
  onChoose: (repoId: string) => void;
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
      </ul>
    </div>
  );
}
