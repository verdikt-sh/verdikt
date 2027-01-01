import { CommandStoredFilesAdapter } from "@repo/core/modules/device-storage/adapters/stored-files/command-stored-files.adapter";
import type {
  ProcessService,
  RunOutput,
} from "@repo/core/modules/process/process.service";
import { beforeEach, describe, expect, it, vi } from "vitest";

const DONE: RunOutput = {
  exit: { code: 0, signal: null, error: null },
  output: new Uint8Array(),
  stderr: new Uint8Array(),
  truncated: false,
  timedOut: false,
};

describe("CommandStoredFilesAdapter, on the commands it writes", () => {
  const run = vi.fn<ProcessService["run"]>();
  let files: CommandStoredFilesAdapter;

  beforeEach(() => {
    run.mockReset();
    run.mockResolvedValue(DONE);
    files = new CommandStoredFilesAdapter({ run });
  });

  it("starts no command for a path that is not absolute, nor for the whole disk", async () => {
    await expect(files.remove(["app"])).rejects.toThrow("absolute");
    await expect(files.remove(["/data/app", "/"])).rejects.toThrow("absolute");
    await expect(files.bytesOf([""])).rejects.toThrow("absolute");

    expect(run).not.toHaveBeenCalled();
  });

  it("gives each path whole, after the end of the options, at the lowest priority", async () => {
    await files.remove(["/data/a b", "/data/$b"]);

    expect(run).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        command: "nice",
        args: ["-n", "19", "rm", "-rf", "--", "/data/a b", "/data/$b"],
      }),
    );
  });

  it("runs no more than two commands at once, however many paths it is asked", async () => {
    let running = 0;
    let most = 0;
    run.mockImplementation(async () => {
      running += 1;
      most = Math.max(most, running);
      await Promise.resolve();
      running -= 1;
      return DONE;
    });

    await files.bytesOf(
      Array.from({ length: 1500 }, (_, index) => `/data/${String(index)}`),
    );

    expect(run).toHaveBeenCalledTimes(8);
    expect(most).toBe(2);
  });

  it("walks a folder once for its size and that of what it holds", async () => {
    run.mockResolvedValue({
      ...DONE,
      output: new TextEncoder().encode(
        "8\t/data/app/node_modules/one\n12\t/data/app/node_modules\n20\t/data/app\n",
      ),
    });

    const sizes = await files.bytesInside({
      folder: "/data/app",
      paths: ["node_modules"],
    });

    expect(run).toHaveBeenCalledTimes(1);
    expect(sizes).toEqual(
      new Map([
        ["/data/app/node_modules", 12_288],
        ["/data/app", 20_480],
      ]),
    );
  });

  it("answers what is short while long walks run", async () => {
    const walked = Promise.withResolvers<RunOutput>();
    run.mockImplementation(({ args }) =>
      args.includes("-d") ? walked.promise : Promise.resolve(DONE),
    );
    const walks = ["/data/a", "/data/b", "/data/c"].map((folder) =>
      files.bytesInside({ folder, paths: [] }),
    );

    await expect(files.bytesOf(["/data/small"])).resolves.toEqual(new Map());

    walked.resolve(DONE);
    await Promise.all(walks);
  });

  it("says a measure cut by its time limit failed, never a smaller size", async () => {
    run.mockResolvedValue({ ...DONE, timedOut: true });

    await expect(files.bytesOf(["/data"])).rejects.toThrow("to the end");
  });

  it("says a removal that failed did", async () => {
    run.mockResolvedValue({
      ...DONE,
      exit: { code: 1, signal: null, error: null },
      stderr: new TextEncoder().encode("Permission denied\n"),
    });

    await expect(files.remove(["/data/a"])).rejects.toThrow(
      "Permission denied",
    );
  });
});
