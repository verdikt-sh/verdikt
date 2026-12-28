import { CqrsModule, QueryBus } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { FakeReleaseAdapter } from "@repo/core/modules/release/adapters/release/fake-release.adapter";
import { RELEASE_PORT } from "@repo/core/modules/release/adapters/release/release.port";
import { CheckReleasesNowQuery } from "@repo/core/modules/release/queries/check-releases-now/check-releases-now.query";
import { FindNewerReleaseQuery } from "@repo/core/modules/release/queries/find-newer-release/find-newer-release.query";
import { CoreReleaseModule } from "@repo/core/modules/release/release.module";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import { InMemoryDatabaseDialectAdapter } from "@repo/core/test-utils/fake-adapters";
import { afterEach, describe, expect, it } from "vitest";

const RELEASE = {
  version: "0.3.0",
  url: "https://github.com/verdikt-sh/verdikt/releases/tag/v0.3.0",
};

const NEWER = { ...RELEASE, breaking: { changes: [], isComplete: true } };

describe("CheckReleasesNowQueryHandler", () => {
  let module: TestingModule;
  let releases: FakeReleaseAdapter;

  async function start(channel = "stable"): Promise<QueryBus> {
    releases = new FakeReleaseAdapter();
    ({ module } = await createCoreTestingModule({
      dialect: new InMemoryDatabaseDialectAdapter(),
      env: {
        VERDIKT_HOST_ADAPTERS: "fake",
        VERDIKT_APP_VERSION: "0.2.1",
        VERDIKT_APP_CHANNEL: channel,
      },
      imports: [
        CqrsModule.forRoot(),
        CoreReleaseModule.forRoot({ testUrl: null }),
      ],
      overrides: [{ provide: RELEASE_PORT, useValue: releases }],
    }));
    await module.init();
    return module.get(QueryBus);
  }

  afterEach(async () => {
    await module.close();
  });

  it("asks right away, even when the daily check already asked", async () => {
    const queryBus = await start();
    await queryBus.execute(new FindNewerReleaseQuery());
    releases.published = RELEASE;

    await expect(
      queryBus.execute(new CheckReleasesNowQuery()),
    ).resolves.toEqual({ status: "newer", release: NEWER });
    expect(releases.asked).toBe(2);
  });

  it("says the app is up to date when no newer release is out", async () => {
    const queryBus = await start();
    releases.published = { ...RELEASE, version: "0.2.1" };

    await expect(
      queryBus.execute(new CheckReleasesNowQuery()),
    ).resolves.toEqual({ status: "current", release: null });
  });

  it("says the releases could not be read", async () => {
    const queryBus = await start();
    releases.failure = new Error("offline");

    await expect(
      queryBus.execute(new CheckReleasesNowQuery()),
    ).resolves.toEqual({ status: "unread", release: null });
  });

  it("never asks from a dev or test build", async () => {
    const queryBus = await start("dev");

    await expect(
      queryBus.execute(new CheckReleasesNowQuery()),
    ).resolves.toEqual({ status: "unchecked", release: null });
    expect(releases.asked).toBe(0);
  });

  it("keeps its answer for the daily check, which asks no sooner", async () => {
    const queryBus = await start();
    releases.published = RELEASE;
    await queryBus.execute(new CheckReleasesNowQuery());

    await expect(
      queryBus.execute(new FindNewerReleaseQuery()),
    ).resolves.toEqual(NEWER);
    expect(releases.asked).toBe(1);
  });
});
