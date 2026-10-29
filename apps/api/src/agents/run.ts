// Runs the agents for one scan. For now only the Market agent, so its answer can be tried
// through POST /scans; the Categoriser and Identity agents join here later.
import type { Market } from '@nullcommerce/shared';
import type { Availability } from '../lib/availability';
import { createFetchPage } from '../lib/fetch-page';
import { createMarketAgent, type ModelConfig } from './market';

export type AgentResults = { market: Market };

export type RunAgents = (
  origin: string,
  availability: Extract<Availability, { allowed: true }>,
) => Promise<AgentResults>;

export const createAgentRunner =
  (modelConfig: ModelConfig): RunAgents =>
  async (origin, availability) => {
    // One fetcher per scan, shared by every agent so they share its budget and cache.
    const fetchPage = createFetchPage({
      origin,
      isAllowed: availability.isAllowed,
      crawlDelaySeconds: availability.crawlDelaySeconds,
    });

    const homepage = await fetchPage(`${origin}/`);
    if (!homepage.ok) throw new Error(`Could not read the homepage: ${homepage.reason}`);

    const market = await createMarketAgent({ modelConfig, fetchPage })(homepage);
    return { market };
  };
