import { definePlugin } from "../../kit/plugin.js";
import { contractHoldsOnlyDeclarations } from "./contract-holds-only-declarations.js";
import { contractIsMountedInHostContract } from "./contract-is-mounted-in-host-contract.js";
import { contractNamesACoreModule } from "./contract-names-a-core-module.js";
import { contractOutputFieldsRequired } from "./contract-output-fields-required.js";
import { noReservedContractKey } from "./no-reserved-contract-key.js";
import { procedureDeclaresAnOutput } from "./procedure-declares-an-output.js";
import { procedureHasACommand } from "./procedure-has-a-command.js";
import { srcHoldsOnlyKnownFiles } from "./src-holds-only-known-files.js";

export default definePlugin("verdikt-sdk", [
  srcHoldsOnlyKnownFiles,
  contractHoldsOnlyDeclarations,
  contractNamesACoreModule,
  contractIsMountedInHostContract,
  procedureDeclaresAnOutput,
  procedureHasACommand,
  contractOutputFieldsRequired,
  noReservedContractKey,
]);
