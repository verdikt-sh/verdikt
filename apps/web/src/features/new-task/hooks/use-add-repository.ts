import { useChooseRepo } from "~/features/new-task/hooks/use-choose-repo";
import { useConnectRepo } from "~/hooks/use-connect-repo";

export function useAddRepository(): () => void {
  const choose = useChooseRepo();
  return useConnectRepo(({ id }) => {
    choose(id);
  });
}
