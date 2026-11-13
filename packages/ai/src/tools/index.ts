// The shopper's tools: seven browser actions, reporting an issue, and deciding. Each lives in its own
// file and shares the visit's state (`visit.ts`).
import { createBackTool } from './back';
import { createCheckDeliveryTool } from './check-delivery';
import { createChooseTool } from './choose';
import { createClickTool } from './click';
import { createDecideTool } from './decide';
import { createOpenTool } from './open';
import { createReportIssueTool } from './report-issue';
import { createScrollTool } from './scroll';
import { createSearchTool } from './search';
import type { Visit } from './visit';

export * from './visit';

export const createShopperTools = (visit: Visit) => ({
  open: createOpenTool(visit),
  click: createClickTool(visit),
  search: createSearchTool(visit),
  check_delivery: createCheckDeliveryTool(visit),
  choose: createChooseTool(visit),
  scroll: createScrollTool(visit),
  back: createBackTool(visit),
  report_issue: createReportIssueTool(visit),
  decide: createDecideTool(visit),
});

export type ShopperTools = ReturnType<typeof createShopperTools>;
