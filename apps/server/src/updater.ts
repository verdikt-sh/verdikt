import { createPinoLogger } from "@repo/logging/logger";
import { z } from "zod";

import { DockerEngine } from "~/updater/docker-engine";
import { ServerUpdater } from "~/updater/server-updater";
import { UpdaterDoor } from "~/updater/updater-door";
import { MIN_SECRET_LENGTH, UPDATER_PORT } from "~/updater/updater-protocol";

const DOCKER_SOCKET = "/var/run/docker.sock";
const STDOUT = 1;

const environmentSchema = z.object({
  VERDIKT_UPDATER_SECRET: z
    .string({ error: "set VERDIKT_UPDATER_SECRET, the same as the server's" })
    .trim()
    .min(MIN_SECRET_LENGTH),
  VERDIKT_COMPOSE_PROJECT: z.string().trim().min(1),
});

async function main(): Promise<void> {
  const logger = createPinoLogger({
    level: "info",
    bindings: { service: "updater" },
    destination: STDOUT,
  });
  const environment = environmentSchema.safeParse(process.env);
  if (!environment.success) {
    logger.fatal("the updater is not set up", {
      issues: z.prettifyError(environment.error),
    });
    process.exit(1);
  }
  const { VERDIKT_UPDATER_SECRET, VERDIKT_COMPOSE_PROJECT } = environment.data;
  const updater = new ServerUpdater({
    docker: new DockerEngine(DOCKER_SOCKET),
    project: VERDIKT_COMPOSE_PROJECT,
    logger,
    now: () => new Date(),
  });
  try {
    await updater.recover();
  } catch (error) {
    logger.fatal("the updater cannot reach Docker", { err: error });
    process.exit(1);
  }
  const door = new UpdaterDoor({
    updater,
    secret: VERDIKT_UPDATER_SECRET,
    logger,
  }).server();
  process.on("SIGTERM", () => {
    door.close();
    void updater.settled().then(() => process.exit(0));
  });
  door.listen(UPDATER_PORT, "0.0.0.0", () => {
    logger.info("the updater waits for the server");
  });
}

void main();
