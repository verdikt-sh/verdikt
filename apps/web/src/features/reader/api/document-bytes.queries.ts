import { queryOptions, useQuery } from "@tanstack/react-query";

import { orpc } from "~/lib/host";

type DrawnFile = {
  taskId: string;
  path: string;
  version: string;
  ofMember: boolean;
};

function documentBytesQuery({ taskId, path, version, ofMember }: DrawnFile) {
  const read = ofMember ? orpc.team.readDocumentBytes : orpc.document.readBytes;
  return queryOptions({
    queryKey: [...read.key({ input: { taskId, path } }), version],
    queryFn: ({ signal }) => read.call({ taskId, path }, { signal }),
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });
}

export function useDocumentBytes(file: DrawnFile) {
  return useQuery(documentBytesQuery(file));
}
