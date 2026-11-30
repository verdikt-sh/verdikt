import { rm } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import { YazlClient } from "@repo/core/modules/export/adapters/archive-writer/yazl.client";
import { ZipArchiveWriterAdapter } from "@repo/core/modules/export/adapters/archive-writer/zip-archive-writer.adapter";
import { ExportNameDomainService } from "@repo/core/modules/export/domain/services/export-name/export-name.domain-service";
import { afterEach, expect, it } from "vitest";
import * as yauzl from "yauzl";

import { recordPerfFigure } from "../../../../../../../scripts/test-env/perf-figures.mts";

const NAME = "verdikt-export-2026-11-13.zip";
const MANY = 10_000;
const MANY_WITHIN_MS = 20_000;

const downloads = join(homedir(), "Downloads");
const encoder = new TextEncoder();

afterEach(async () => {
  await rm(downloads, { recursive: true, force: true });
});

it(`writes ${MANY} small entries within ${MANY_WITHIN_MS} ms`, async () => {
  const writer = new ZipArchiveWriterAdapter(
    new YazlClient(),
    new ExportNameDomainService(),
  );

  const started = performance.now();
  const archive = await writer.open(NAME);
  for (let index = 0; index < MANY; index += 1) {
    await archive.add({
      path: `task/${index}.md`,
      bytes: encoder.encode(`${index}\n`),
    });
  }
  await archive.close();
  const tookMs = performance.now() - started;

  recordPerfFigure({
    name: `Export: write ${String(MANY)} small entries to a zip (one run)`,
    value: tookMs,
    budget: MANY_WITHIN_MS,
  });
  expect(tookMs).toBeLessThan(MANY_WITHIN_MS);
  const zip = await yauzl.openPromise(join(downloads, NAME));
  try {
    expect(zip.entryCount).toBe(MANY);
  } finally {
    zip.close();
  }
});
