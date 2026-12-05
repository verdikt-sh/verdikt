export type ParcelEventType = "create" | "update" | "delete";

export interface ParcelEvent {
  type: ParcelEventType;
  path: string;
}

export type ParcelCallback = (
  error: Error | null,
  events: readonly ParcelEvent[],
) => void;

export interface ParcelSubscription {
  unsubscribe(): Promise<void>;
}

type ParcelWatcher = typeof import("@parcel/watcher");

export class ParcelWatcherClient {
  private loaded: Promise<ParcelWatcher> | null = null;

  public async subscribe(
    folder: string,
    callback: ParcelCallback,
  ): Promise<ParcelSubscription> {
    const watcher = await this.load();
    return watcher.subscribe(folder, callback);
  }

  private load(): Promise<ParcelWatcher> {
    this.loaded ??= import("@parcel/watcher").catch((error: unknown) => {
      this.loaded = null;
      throw error;
    });
    return this.loaded;
  }
}
