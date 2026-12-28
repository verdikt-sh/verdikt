import { definePlugin } from "../../kit/plugin.js";
import { controllerDeclaresOneExecuteRoute } from "./controller-declares-one-execute-route.js";
import { controllerInjectsOnlyBuses } from "./controller-injects-only-buses.js";
import { databaseStaysBehindPorts } from "./database-stays-behind-ports.js";
import { importsStayInBounds } from "./imports-stay-in-bounds.js";
import { routePathsComeFromRoutes } from "./route-paths-come-from-routes.js";
import { routesFileIsALiteralObject } from "./routes-file-is-a-literal-object.js";
import { writeOnlyInRepository } from "./write-only-in-repository.js";

export default definePlugin("verdikt-server", [
  controllerDeclaresOneExecuteRoute,
  controllerInjectsOnlyBuses,
  routePathsComeFromRoutes,
  routesFileIsALiteralObject,
  importsStayInBounds,
  writeOnlyInRepository,
  databaseStaysBehindPorts,
]);
