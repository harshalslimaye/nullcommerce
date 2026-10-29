import { describe, expect, test } from 'bun:test';
import type { FetchedPage } from '../../src/lib/fetch-page';
import { createFetchPageTool, describeHomepage } from '../../src/shared/store-agent-helpers';

const runTool = (tool: ReturnType<typeof createFetchPageTool>, url: string) =>
  tool.execute?.({ url }, { toolCallId: 'call-1', messages: [], context: {} });

describe('createFetchPageTool', () => {
  test('fetches the page the model asks for', async () => {
    const asked: string[] = [];
    const page: FetchedPage = {
      ok: true,
      url: 'https://example-watches.in/pages/contact',
      title: 'Contact',
      text: 'Jaipur, Rajasthan, India',
      links: [],
      likelyNeedsJs: false,
    };
    const tool = createFetchPageTool(async (url) => {
      asked.push(url);
      return page;
    }, 'Fetch a page');

    expect(await runTool(tool, '/pages/contact')).toEqual(page);
    expect(asked).toEqual(['/pages/contact']);
  });

  test('returns a refusal to the model instead of throwing', async () => {
    const tool = createFetchPageTool(
      async () => ({ ok: false, reason: 'blocked_path' }),
      'Fetch a page',
    );

    expect(await runTool(tool, '/account')).toEqual({ ok: false, reason: 'blocked_path' });
  });

  test('uses the description the agent gives it', () => {
    const tool = createFetchPageTool(
      async () => ({ ok: false, reason: 'off_site' }),
      'Open collection pages',
    );

    expect(tool.description).toBe('Open collection pages');
  });
});

describe('describeHomepage', () => {
  test('lists the address, title, text and links', () => {
    const text = describeHomepage({
      ok: true,
      url: 'https://example-watches.in/',
      title: 'Example Watches',
      text: 'Automatic watches',
      links: [
        { url: 'https://example-watches.in/collections/watches', text: 'Watches' },
        { url: 'https://example-watches.in/', text: '' },
      ],
      likelyNeedsJs: false,
    });

    expect(text).toBe(
      [
        'Homepage: https://example-watches.in/',
        'Title: Example Watches',
        'Text:\nAutomatic watches',
        'Links:\n- Watches: https://example-watches.in/collections/watches\n- (no text): https://example-watches.in/',
      ].join('\n\n'),
    );
  });
});
