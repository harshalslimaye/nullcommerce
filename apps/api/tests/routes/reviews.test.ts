import { describe, expect, test } from 'bun:test';
import { defaultTop, type ListReviewsQuery, maxTop } from '@nullcommerce/shared';
import { createApp } from '../../src/app';
import { stubApp, stubServices } from '../helpers/app';

const path = '/rest/v01/reviews';

// An app whose review service records the queries it is asked for.
const recordingApp = () => {
  const queries: ListReviewsQuery[] = [];
  const app = createApp({
    ...stubServices,
    reviews: {
      ...stubServices.reviews,
      async list(query) {
        queries.push(query);
        return [];
      },
    },
  });

  return { app, queries };
};

const withFilter = (filter: string) => `${path}?$filter=${encodeURIComponent(filter)}`;

describe('GET /reviews', () => {
  test('returns the service result with 200', async () => {
    const res = await stubApp().request(path);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([]);
  });

  test('passes no filters and the default page when there are no parameters', async () => {
    const { app, queries } = recordingApp();

    await app.request(path);
    await app.request(`${path}?$filter=`);

    const everything = { filters: [], top: defaultTop, skip: 0 };
    expect(queries).toEqual([everything, everything]);
  });

  test('passes the parsed $filter to the service', async () => {
    const { app, queries } = recordingApp();

    await app.request(withFilter("sentiment eq 'negative' and category eq null and source ne 'a'"));

    expect(queries).toEqual([
      {
        filters: [
          { field: 'sentiment', operator: 'eq', value: 'negative' },
          { field: 'category', operator: 'eq', value: null },
          { field: 'source', operator: 'ne', value: 'a' },
        ],
        top: defaultTop,
        skip: 0,
      },
    ]);
  });

  test('passes $top and $skip to the service', async () => {
    const { app, queries } = recordingApp();

    await app.request(`${path}?$top=25&$skip=50`);

    expect(queries).toEqual([{ filters: [], top: 25, skip: 50 }]);
  });

  test.each([
    ['an unknown parameter', 'sentiment=negative'],
    ['an unsupported OData option', '$orderby=text'],
    ['a $top above the maximum', `$top=${maxTop + 1}`],
    ['a negative $skip', '$skip=-5'],
    ['an unknown property', `$filter=${encodeURIComponent("text eq 'x'")}`],
    ['an unknown sentiment', `$filter=${encodeURIComponent("sentiment eq 'angry'")}`],
    [
      'an operator other than eq and ne',
      `$filter=${encodeURIComponent("sentiment gt 'negative'")}`,
    ],
    ['or', `$filter=${encodeURIComponent("sentiment eq 'negative' or category eq null")}`],
  ])('rejects %s without asking the service', async (_, query) => {
    const { app, queries } = recordingApp();

    const res = await app.request(`${path}?${query}`);

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'invalid_request' });
    expect(queries).toEqual([]);
  });
});
