// Pieces every agent uses: the model settings it is given, the homepage it starts from, and its
// one way to open more pages.

import { type ToolLoopAgentSettings, tool } from 'ai';
import { z } from 'zod';
import type { FetchedPage, FetchPage } from '../lib/fetch-page';

// The model and its options, e.g. from createXaiConfig. Agents never read env.
export type ModelConfig = Pick<ToolLoopAgentSettings, 'model' | 'providerOptions'>;

export type Homepage = Extract<FetchedPage, { ok: true }>;

// The homepage as the model first sees it: its address, title, text and where its links go.
export const describeHomepage = (homepage: Homepage) =>
  [
    `Homepage: ${homepage.url}`,
    `Title: ${homepage.title}`,
    `Text:\n${homepage.text}`,
    `Links:\n${homepage.links.map((link) => `- ${link.text || '(no text)'}: ${link.url}`).join('\n')}`,
  ].join('\n\n');

// An agent's only way to open a page, through the scan's fetcher and all of its checks. A refusal
// is returned as it is, so the model reads the reason and tries another page. Each agent says in
// the description which pages it should use this for.
export const createFetchPageTool = (fetchPage: FetchPage, description: string) =>
  tool({
    description,
    inputSchema: z.object({
      url: z.string().describe('A page on this store, absolute or relative to its address'),
    }),
    execute: ({ url }) => fetchPage(url),
  });
