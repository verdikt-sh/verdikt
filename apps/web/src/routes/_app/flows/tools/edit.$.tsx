import { createFileRoute } from "@tanstack/react-router";

import { NEW_CONVERSATION } from "~/hooks/use-shown-flow-conversation";
import { serverQuery } from "~/lib/host-queries";
import { toolCallsQuery, toolGroupsQuery, toolQuery } from "~/lib/tool-queries";
import { toolAt, validateToolEditSearch } from "~/lib/tool-ref";

export const Route = createFileRoute("/_app/flows/tools/edit/$")({
  staticData: { rightPanel: false },
  validateSearch: validateToolEditSearch,
  loaderDeps: ({ search: { repo, conversation } }) => ({ repo, conversation }),
  loader: ({
    context: { queryClient },
    params: { _splat: name = "" },
    deps: { repo, conversation },
  }) => {
    const conversationId =
      conversation === NEW_CONVERSATION ? null : conversation;
    void queryClient
      .query(toolGroupsQuery())
      .then((groups) => {
        const listed = toolAt(groups, { name, repo });
        return listed === null || conversationId === undefined
          ? null
          : Promise.all([
              queryClient.query(
                toolQuery({ repoId: listed.repoId, name }, conversationId),
              ),
              queryClient
                .query({ ...serverQuery(), staleTime: Infinity })
                .then(({ shown }) =>
                  queryClient.query(toolCallsQuery(listed, shown)),
                ),
            ]);
      })
      .catch(() => null);
  },
});
