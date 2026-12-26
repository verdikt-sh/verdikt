import "reflect-metadata";
import type { INestApplicationContext } from "@nestjs/common";

import { AccountsService } from "~/accounts/accounts.service";
import { createCli } from "~/app.factory";
import { BlobStores } from "~/blob-store/blob-stores";
import { COPY_BLOBS_USAGE, CopyBlobsCli } from "~/blob-store/copy-blobs-cli";
import { readingFrom } from "~/blob-store/define-blob-store";

const USAGE = `Usage: node dist/cli.js first-admin-link\n       node dist/cli.js ${COPY_BLOBS_USAGE}`;

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function issueFirstAdminLink(
  app: INestApplicationContext,
): Promise<number> {
  const { issued, refusal } = await app
    .get(AccountsService)
    .reissueFirstAdminLink();
  if (issued === null) {
    process.stderr.write(`${refusal}\n`);
    return 1;
  }
  process.stdout.write(`${issued.url}\n`);
  return 0;
}

async function firstAdminLink(): Promise<number> {
  let app: INestApplicationContext | null = null;
  let code: number;
  try {
    app = await createCli();
    code = await issueFirstAdminLink(app);
  } catch (error) {
    process.stderr.write(
      `Could not issue a first admin link: ${messageOf(error)}\n`,
    );
    code = 1;
  }
  try {
    await app?.close();
  } catch (error) {
    process.stderr.write(
      `Could not close the database connection: ${messageOf(error)}\n`,
    );
    return 1;
  }
  return code;
}

async function run([command, ...args]: string[]): Promise<number> {
  if (command === "first-admin-link") {
    return firstAdminLink();
  }
  if (command === "copy-blobs") {
    const stores = new BlobStores(readingFrom(process.env));
    return new CopyBlobsCli({
      open: async (address) => stores.at(address).open(),
      out: (text) => {
        process.stdout.write(text);
      },
      err: (text) => {
        process.stderr.write(text);
      },
    }).run(args);
  }
  process.stderr.write(`${USAGE}\n`);
  return 1;
}

run(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    process.stderr.write(`${messageOf(error)}\n`);
    process.exitCode = 1;
  },
);
