export class GatheredLoad<Value> {
  private readonly loading = new Map<string, Promise<Value | null>>();
  private asked = new Map<string, PromiseWithResolvers<Value | null>>();

  public constructor(
    private readonly loadAll: (
      keys: readonly string[],
    ) => Promise<ReadonlyMap<string, Value>>,
  ) {}

  public load(key: string): Promise<Value | null> {
    const loading = this.loading.get(key);
    if (loading !== undefined) {
      return loading;
    }
    if (this.asked.size === 0) {
      setImmediate(() => {
        void this.loadAsked();
      });
    }
    const answer = Promise.withResolvers<Value | null>();
    this.asked.set(key, answer);
    this.loading.set(key, answer.promise);
    return answer.promise;
  }

  private async loadAsked(): Promise<void> {
    const { asked } = this;
    this.asked = new Map();
    try {
      const loaded = await this.loadAll([...asked.keys()]);
      for (const [key, answer] of asked) {
        answer.resolve(loaded.get(key) ?? null);
      }
    } catch (error) {
      for (const answer of asked.values()) {
        answer.reject(error);
      }
    } finally {
      for (const key of asked.keys()) {
        this.loading.delete(key);
      }
    }
  }
}
