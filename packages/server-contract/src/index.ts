import { accountContract } from "./account.contract.js";
import { compatibilityContract } from "./compatibility.contract.js";
import { conversationsContract } from "./conversations.contract.js";
import { costsContract } from "./costs.contract.js";
import { devicesContract } from "./devices.contract.js";
import { documentsContract } from "./documents.contract.js";
import { flowStepStartsContract } from "./flow-step-starts.contract.js";
import { frictionsContract } from "./frictions.contract.js";
import { insightsContract } from "./insights.contract.js";
import { linksContract } from "./links.contract.js";
import { loadContract } from "./load.contract.js";
import { membersContract } from "./members.contract.js";
import { sendingContract } from "./sending.contract.js";
import { serverUpdateContract } from "./server-update.contract.js";
import { skillUsesContract } from "./skill-uses.contract.js";
import { storageContract } from "./storage.contract.js";
import { syncContract } from "./sync.contract.js";

export const SERVER_API_PREFIX = "/api/v1";

export const serverContract = {
  compatibility: compatibilityContract,
  account: accountContract,
  links: linksContract,
  devices: devicesContract,
  members: membersContract,
  sync: syncContract,
  documents: documentsContract,
  conversations: conversationsContract,
  load: loadContract,
  skillUses: skillUsesContract,
  flowStepStarts: flowStepStartsContract,
  frictions: frictionsContract,
  costs: costsContract,
  insights: insightsContract,
  storage: storageContract,
  sending: sendingContract,
  serverUpdate: serverUpdateContract,
};

export type ServerContract = typeof serverContract;
