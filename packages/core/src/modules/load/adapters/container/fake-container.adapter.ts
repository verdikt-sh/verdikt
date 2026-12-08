import type {
  ContainerList,
  ContainerPort,
  ContainerUsage,
  ContainerView,
} from "@repo/core/modules/load/adapters/container/container.port";

export class FakeContainerAdapter implements ContainerPort {
  public reachable = true;
  public lists = 0;
  private readonly containers = new Map<string, ContainerView>();
  private readonly usages = new Map<string, ContainerUsage>();

  public run(view: ContainerView, usage: Omit<ContainerUsage, "id">): void {
    this.containers.set(view.id, view);
    this.usages.set(view.id, { id: view.id, ...usage });
  }

  public measure(usage: ContainerUsage): void {
    this.usages.set(usage.id, usage);
  }

  public stop(id: string): void {
    this.containers.delete(id);
    this.usages.delete(id);
  }

  public list(): Promise<ContainerList> {
    this.lists += 1;
    return Promise.resolve(
      this.reachable
        ? [...this.containers.values()].map((view) => ({ ...view }))
        : "unreachable",
    );
  }

  public usage(ids: readonly string[]): Promise<ContainerUsage[]> {
    return Promise.resolve(
      this.reachable
        ? ids.flatMap((id) => {
            const usage = this.usages.get(id);
            return usage === undefined ? [] : [{ ...usage }];
          })
        : [],
    );
  }
}
