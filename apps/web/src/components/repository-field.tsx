import type { Repo } from "@repo/sdk";
import { useId } from "react";

import { FieldRow } from "~/components/field-row";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { useConnectRepo } from "~/hooks/use-connect-repo";

const ADD_REPOSITORY = "add-repository";

export function RepositoryField({
  repos,
  repo,
  onRepo,
}: {
  repos: readonly Repo[];
  repo: Repo;
  onRepo: (id: string) => void;
}) {
  const connect = useConnectRepo(({ id }) => {
    onRepo(id);
  });
  return (
    <FieldRow label="Repository" labelId={useId()}>
      <Select
        value={repo.id}
        onValueChange={(value) => {
          if (value === ADD_REPOSITORY) {
            connect();
          } else {
            onRepo(value);
          }
        }}
      >
        <SelectTrigger aria-label="Repository" size="sm">
          <SelectValue />
        </SelectTrigger>
        <SelectContent position="popper" align="start">
          {repos.map(({ id, name }) => (
            <SelectItem key={id} value={id}>
              {name}
            </SelectItem>
          ))}
          <SelectSeparator />
          <SelectItem value={ADD_REPOSITORY}>Add repository…</SelectItem>
        </SelectContent>
      </Select>
    </FieldRow>
  );
}
