import { serviceSuite } from "@repo/core/test-utils/service-exhaustive-suite";
import {
  deliveryScenario,
  EDITS,
} from "@repo/core/test-utils/sync-delivery-scenarios";

const { task, comment, document, activity } = EDITS;

serviceSuite(deliveryScenario([task], { acknowledgesAnyRevision: true }));
serviceSuite(deliveryScenario([task], { elsewhere: true }));
serviceSuite(
  deliveryScenario([task], {
    refusal: true,
    acknowledgesAnyRevision: true,
  }),
);
serviceSuite(deliveryScenario([comment]));
serviceSuite(deliveryScenario([comment], { refusal: true }));
serviceSuite(deliveryScenario([document]));
serviceSuite(deliveryScenario([activity]));
