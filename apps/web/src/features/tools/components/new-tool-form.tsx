import type { Repo, ToolLevel } from "@repo/sdk";
import { exceptionCodeOf } from "@repo/sdk/exception-codes";
import { useNavigate } from "@tanstack/react-router";
import { SquareArrowOutUpRight } from "lucide-react";
import type { ReactNode } from "react";

import { useCreateToolFile } from "~/api/tool.mutations";
import { useToolGroups } from "~/api/tool.queries";
import { AskAgentButton } from "~/components/ask-agent-button";
import { Button } from "~/components/ui/button";
import { Card, CardTitle } from "~/components/ui/card";
import { Textarea } from "~/components/ui/textarea";
import {
  ToolNameField,
  ToolUseField,
} from "~/features/tools/components/new-tool-fields";
import { ToldDialog } from "~/features/tools/components/told-dialog";
import { useStartToolConversation } from "~/features/tools/hooks/use-start-tool-conversation";
import { newToolNameProblem } from "~/features/tools/lib/new-tool-name";
import { useClose } from "~/hooks/use-close";
import { useConfirm } from "~/hooks/use-confirm";
import type { useInFlight } from "~/hooks/use-in-flight";
import { useDefaultEditorName } from "~/hooks/use-open-path";
import { notifyFailure } from "~/lib/notify";
import { listedToolsOf, toolSearchIn } from "~/lib/tool-ref";

export type NewToolDraft = {
  typed: string;
  request: string;
  notifier: boolean;
};

const NAME_EXAMPLE = "clients/add";

const NOTIFIER_NAME_EXAMPLE = "phone/notify";

const NOTIFIER_REQUEST = [
  "Send Verdikt’s notifications to …",
  "Wait for my answer there, and ignore everyone else.",
  "End each message with how to answer it, or say to open Verdikt.",
].join("\n");

function askedAsNotifier(request: string): string {
  return `${request}\n\nMake it a notifier tool, one that receives Verdikt's notifications, as the guide says: its header holds \`notifier: true\`.`;
}

function requestFor(notifier: boolean, request: string): string {
  if (notifier) return request.trim() === "" ? NOTIFIER_REQUEST : request;
  return request === NOTIFIER_REQUEST ? "" : request;
}

export function newToolDraft(notifier: boolean): NewToolDraft {
  return { typed: "", request: requestFor(notifier, ""), notifier };
}

function whereWritten(
  agentName: string,
  { level, repo }: { level: ToolLevel; repo: Repo | null },
): string {
  return level === "personal" || repo === null
    ? `${agentName} writes the script in ~/.verdikt/tools/, so you have it in all your repositories. Then Verdikt checks it. Nothing is pushed.`
    : `${agentName} writes the script in your checkout of ${repo.name}, on the branch it is on. Then Verdikt checks it. Nothing is pushed.`;
}

function WriteItYourself({
  repoId,
  name,
  lock: { inFlight, begin, end },
  alone,
}: {
  repoId: string | null;
  name: string | null;
  lock: ReturnType<typeof useInFlight>;
  alone: boolean;
}) {
  const navigate = useNavigate();
  const editor = useDefaultEditorName();
  const createFile = useCreateToolFile();
  if (editor === undefined) {
    return null;
  }
  const openEmpty = (): void => {
    if (name === null || !begin()) {
      return;
    }
    const showTool = (): void => {
      void navigate({
        to: "/flows/tools/$",
        params: { _splat: name },
        search: toolSearchIn(repoId),
      });
    };
    createFile.mutate(
      { repoId, name },
      {
        onSuccess: showTool,
        onError: (error) => {
          if (exceptionCodeOf(error) === "TOOL.FILE_NOT_OPENED") {
            showTool();
          }
          notifyFailure(error, {
            code: "UNEXPECTED",
            values: { name: editor },
          });
        },
        onSettled: end,
      },
    );
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-note-muted">
        {alone ? "Write it yourself:" : "Or write it yourself:"}
      </span>
      <Button
        variant="outline"
        size="sm"
        disabled={name === null || inFlight}
        onClick={openEmpty}
      >
        <SquareArrowOutUpRight aria-hidden="true" data-icon="inline-start" />
        Open an empty file in {editor}
      </Button>
    </div>
  );
}

export function NewToolForm({
  level,
  repo,
  draft: { typed, request, notifier: isAsked },
  onDraft,
  children,
}: {
  level: ToolLevel;
  repo: Repo | null;
  draft: NewToolDraft;
  onDraft: (change: Partial<NewToolDraft>) => void;
  children: ReactNode;
}) {
  const navigate = useNavigate();
  const { groups } = useToolGroups();
  const conversation = useStartToolConversation();
  const { writing } = conversation;
  const repoId = repo?.id ?? null;
  const notifier = isAsked && level === "personal";
  const here =
    groups === null
      ? []
      : listedToolsOf(groups)
          .filter((listed) => listed.repoId === repoId)
          .map(({ tool }) => tool);
  const problem = newToolNameProblem(typed, here);
  const name = typed.trim() === "" || problem !== null ? null : typed.trim();
  const ready = conversation.ready && name !== null && request.trim() !== "";

  const askAgent = (): void => {
    if (ready) {
      conversation.start({
        repoId,
        name,
        purpose: "new",
        request: notifier ? askedAsNotifier(request.trim()) : request.trim(),
      });
    }
  };
  useConfirm(askAgent, true);
  useClose(() => {
    if (typed === "" && requestFor(false, request) === "") {
      void navigate({ to: "/flows/tools" });
    }
  });

  return (
    <>
      <div className="flex flex-col gap-3">
        {children}
        <ToolNameField
          name={typed}
          example={notifier ? NOTIFIER_NAME_EXAMPLE : NAME_EXAMPLE}
          problem={problem}
          onName={(next) => {
            onDraft({ typed: next });
          }}
        />
        {level === "personal" && (
          <ToolUseField
            notifier={isAsked}
            onNotifier={(next) => {
              onDraft({
                notifier: next,
                request: requestFor(next, request),
              });
            }}
          />
        )}
      </div>
      {!writing.none && (
        <Card edge="border" size="sm">
          <form
            aria-label="Describe this tool"
            className="flex flex-col gap-3 px-3"
            onSubmit={(event) => {
              event.preventDefault();
              askAgent();
            }}
          >
            <CardTitle>Describe this tool</CardTitle>
            <Textarea
              aria-label="What the tool should do"
              text="body"
              placeholder="e.g. add a client to our project through our API. The key is MY_API_KEY, in .env. It writes data, so ask me before each run."
              value={request}
              onChange={(event) => {
                onDraft({ request: event.target.value });
              }}
            />
            {writing.agent !== null && (
              <p className="text-note-muted">
                {whereWritten(writing.agent.shortLabel, { level, repo })}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <AskAgentButton writing={writing} ready={ready} />
              {writing.agent !== null && (
                <ToldDialog agentName={writing.agent.shortLabel} />
              )}
            </div>
          </form>
        </Card>
      )}
      <WriteItYourself
        repoId={repoId}
        name={name}
        lock={conversation.lock}
        alone={writing.none}
      />
    </>
  );
}
