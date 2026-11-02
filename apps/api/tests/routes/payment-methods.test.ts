import { describe, expect, test } from 'bun:test';
import { defaultTop, type ListPaymentMethodsQuery, maxTop } from '@nullcommerce/shared';
import { createApp } from '../../src/app';
import { stubApp, stubServices } from '../helpers/app';

const path = '/rest/v01/payment-methods';

// An app whose payment method service records the queries it is asked for.
const recordingApp = () => {
  const queries: ListPaymentMethodsQuery[] = [];
  const app = createApp({
    ...stubServices,
    paymentMethods: {
      ...stubServices.paymentMethods,
      async list(query) {
        queries.push(query);
        return [];
      },
    },
  });

  return { app, queries };
};

const withFilter = (filter: string) => `${path}?$filter=${encodeURIComponent(filter)}`;

describe('GET /payment-methods', () => {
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

    await app.request(withFilter("country eq 'IN' and type eq 'card' and branded eq false"));

    expect(queries).toEqual([
      {
        filters: [
          { field: 'country', operator: 'eq', value: 'IN' },
          { field: 'type', operator: 'eq', value: 'card' },
          { field: 'branded', operator: 'eq', value: false },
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
    ['an unknown parameter', 'country=IN'],
    ['an unsupported OData option', '$orderby=code'],
    ['a $top above the maximum', `$top=${maxTop + 1}`],
    ['a negative $skip', '$skip=-5'],
    ['an unknown property', `$filter=${encodeURIComponent("label eq 'UPI'")}`],
    ['an unknown type', `$filter=${encodeURIComponent("type eq 'crypto'")}`],
    ['a malformed country', `$filter=${encodeURIComponent("country eq 'india'")}`],
    ['a branded value other than true or false', `$filter=${encodeURIComponent('branded eq 1')}`],
    ['an operator other than eq and ne', `$filter=${encodeURIComponent("country gt 'IN'")}`],
    ['or', `$filter=${encodeURIComponent("country eq 'IN' or country eq 'US'")}`],
  ])('rejects %s without asking the service', async (_, query) => {
    const { app, queries } = recordingApp();

    const res = await app.request(`${path}?${query}`);

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'invalid_request' });
    expect(queries).toEqual([]);
  });
});
