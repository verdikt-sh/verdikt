import { Link } from "@tanstack/react-router";
import { Ellipsis, Plus, Unplug } from "lucide-react";

import { useDisconnectRepo } from "~/api/repo.mutations";
import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { notifyFailure } from "~/lib/notify";

type RepoMenuProps = { repoId: string; name: string };

export function RepoMenu({ repoId, name }: RepoMenuProps) {
  const disconnect = useDisconnectRepo();
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost-muted"
          size="icon-sm"
          aria-label={`Actions of ${name}`}
        >
          <Ellipsis aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuItem asChild>
          <Link to="/flows/new" search={{ repo: repoId }}>
            <Plus aria-hidden="true" />
            New flow here
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={disconnect.isPending}
          onSelect={() => {
            disconnect.mutate(
              { repoId },
              {
                onError: (error) => {
                  notifyFailure(error, "REPO.NOT_DISCONNECTED");
                },
              },
            );
          }}
        >
          <Unplug aria-hidden="true" />
          Disconnect repository
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
