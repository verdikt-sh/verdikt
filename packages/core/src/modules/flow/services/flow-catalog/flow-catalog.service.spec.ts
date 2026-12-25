import { FlowService } from "@repo/core/modules/flow/flow.service";
import { ABSENT_FOLDER_RETRY_MS } from "@repo/core/modules/flow/services/flow-folder-watch/flow-folder-watch.service";
import {
  FETCH_EVERY_MS,
  OrganisationPluginService,
} from "@repo/core/modules/organisation-plugin/organisation-plugin.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import {
  bootFlows,
  FAKE_HOME,
  FLOW_BED_ROOT,
  type FlowBed,
} from "@repo/core/test-utils/flow-testing";
import { PLUGIN_CLONE } from "@repo/core/test-utils/organisation-plugin-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const PROJECT_FLOWS = `${FLOW_BED_ROOT}/.verdikt/flows`;
const PERSONAL_FLOWS = `${FAKE_HOME}/.verdikt/flows`;
const ORGANISATION_FLOWS = `${PLUGIN_CLONE}/flows`;
const WAIT = { timeout: 1000, interval: 5 };

describe("the flow catalog watched on disk", () => {
  let bed: FlowBed;
  let stop: AbortController;

  beforeEach(async () => {
    bed = await bootFlows({ plugin: { namespace: "northwind" } });
    bed.flowDisk.put(PROJECT_FLOWS, [{ name: "ship", text: "steps:\n" }]);
    stop = new AbortController();
  });

  afterEach(async () => {
    stop.abort();
    await bed.module.close();
    vi.useRealTimers();
  });

  function watchCatalog() {
    return bed.module.get(FlowService).watchCatalog({ signal: stop.signal });
  }

  it("watches the flow folders of the repos, of the user and of the organisation plugin, and the folders of the MCP declarations of the repos and of the user, and of the remote refs of a repo without a base ref, while the catalog is watched", async () => {
    const changes = watchCatalog();
    const first = changes.next();

    await vi.waitFor(() => {
      expect(bed.watcher.watched.toSorted()).toEqual(
        [
          ORGANISATION_FLOWS,
          `${FAKE_HOME}/.verdikt`,
          PROJECT_FLOWS,
          `${FLOW_BED_ROOT}/.verdikt`,
          PERSONAL_FLOWS,
          `${FLOW_BED_ROOT}/.git/refs/remotes/origin`,
        ].toSorted(),
      );
    }, WAIT);
    stop.abort();
    await expect(first).resolves.toEqual({ done: true, value: undefined });
  });

  it("tells the watchers when a flow file is edited by hand", async () => {
    const changes = watchCatalog();
    const first = changes.next();
    await vi.waitFor(() => {
      expect(bed.watcher.watched).toContain(PROJECT_FLOWS);
    }, WAIT);

    bed.watcher.write(`${PROJECT_FLOWS}/ship.yaml`);

    await expect(first).resolves.toEqual({ done: false, value: {} });
  });

  it("tells the watchers when the organisation plugin is updated", async () => {
    const changes = watchCatalog();
    const first = changes.next();

    bed.clock.advance(FETCH_EVERY_MS);
    await bed.module.get(OrganisationPluginService).refresh();

    await expect(first).resolves.toEqual({ done: false, value: {} });
  });

  it("watches the flow folder of a repo once the repo module announces it was added, and tells the watchers", async () => {
    const changes = watchCatalog();
    const first = changes.next();
    await vi.waitFor(() => {
      expect(bed.watcher.watched).toHaveLength(6);
    }, WAIT);

    await bed.addRepo({ root: "/code/billing", userName: "Ada" });

    await expect(first).resolves.toEqual({ done: false, value: {} });
    const second = changes.next();
    await vi.waitFor(() => {
      expect(bed.watcher.watched).toContain("/code/billing/.verdikt/flows");
    }, WAIT);
    bed.watcher.write("/code/billing/.verdikt/flows/release.yaml");
    await expect(second).resolves.toEqual({ done: false, value: {} });
  });

  it("watches a flow folder that did not exist yet once it is made, and tells the watchers", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    bed.watcher.absent.add(PERSONAL_FLOWS);
    const changes = watchCatalog();
    const first = changes.next();
    await vi.waitFor(() => {
      expect(bed.watcher.watched).toHaveLength(5);
    }, WAIT);

    bed.watcher.absent.delete(PERSONAL_FLOWS);
    await vi.advanceTimersByTimeAsync(ABSENT_FOLDER_RETRY_MS);

    await vi.waitFor(() => {
      expect(bed.watcher.watched).toContain(PERSONAL_FLOWS);
    }, WAIT);
    await expect(first).resolves.toEqual({ done: false, value: {} });
  });

  it("reads nothing again while a missing flow folder is still missing", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    bed.watcher.absent.add(PERSONAL_FLOWS);
    const changes = watchCatalog();
    let told = false;
    void changes.next().then(() => {
      told = true;
    });
    await vi.waitFor(() => {
      expect(bed.watcher.watched).toHaveLength(5);
    }, WAIT);
    const repos = vi.spyOn(bed.module.get(RepoService), "connected");
    const skills = vi.spyOn(bed.skillDisk, "files");

    await vi.advanceTimersByTimeAsync(ABSENT_FOLDER_RETRY_MS * 5);

    expect(repos).not.toHaveBeenCalled();
    expect(skills).not.toHaveBeenCalled();
    expect(told).toBe(false);
  });

  it("lets the flow folders go once nobody watches the catalog", async () => {
    const changes = watchCatalog();
    const first = changes.next();
    await vi.waitFor(() => {
      expect(bed.watcher.watched).toHaveLength(6);
    }, WAIT);

    stop.abort();
    await first;
    await changes.return({});

    await vi.waitFor(() => {
      expect(bed.watcher.watched).toEqual([]);
    }, WAIT);
  });
});

describe("the flow catalog when the app quits", () => {
  it("lets the app quit while the flow folders are still being looked up, as when the login shell is still being read", async () => {
    const bed = await bootFlows();
    const lookup = vi
      .spyOn(bed.skillDisk, "files")
      .mockReturnValue(new Promise(() => {}));
    const changes = bed.module
      .get(FlowService)
      .watchCatalog({ signal: new AbortController().signal });
    void changes.next();
    await vi.waitFor(() => {
      expect(lookup).toHaveBeenCalled();
    }, WAIT);

    await bed.module.close();

    expect(bed.watcher.watched).toEqual([]);
  }, 5000);
});
