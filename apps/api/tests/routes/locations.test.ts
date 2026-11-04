import { describe, expect, test } from 'bun:test';
import { defaultTop, type ListLocationsQuery, maxTop } from '@nullcommerce/shared';
import { createApp } from '../../src/app';
import { stubApp, stubServices } from '../helpers/app';

const path = '/rest/v01/locations';

// An app whose location service records the queries it is asked for.
const recordingApp = () => {
  const queries: ListLocationsQuery[] = [];
  const app = createApp({
    ...stubServices,
    locations: {
      ...stubServices.locations,
      async list(query) {
        queries.push(query);
        return [];
      },
    },
  });

  return { app, queries };
};

const withFilter = (filter: string) => `${path}?$filter=${encodeURIComponent(filter)}`;

describe('GET /locations', () => {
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

    await app.request(withFilter("country eq 'IN' and region eq null and postalCode ne '440012'"));

    expect(queries).toEqual([
      {
        filters: [
          { field: 'country', operator: 'eq', value: 'IN' },
          { field: 'region', operator: 'eq', value: null },
          { field: 'postalCode', operator: 'ne', value: '440012' },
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
    ['an unknown parameter', 'city=Nagpur'],
    ['an unsupported OData option', '$orderby=city'],
    ['a $top above the maximum', `$top=${maxTop + 1}`],
    ['a negative $skip', '$skip=-5'],
    ['an unknown property', `$filter=${encodeURIComponent('population eq 100')}`],
    ['a malformed country', `$filter=${encodeURIComponent("country eq 'india'")}`],
    ['an unquoted city', `$filter=${encodeURIComponent('city eq Nagpur')}`],
    ['an empty postal code', `$filter=${encodeURIComponent("postalCode eq ''")}`],
    ['an operator other than eq and ne', `$filter=${encodeURIComponent("city gt 'A'")}`],
    ['or', `$filter=${encodeURIComponent("city eq 'A' or city eq 'B'")}`],
  ])('rejects %s without asking the service', async (_, query) => {
    const { app, queries } = recordingApp();

    const res = await app.request(`${path}?${query}`);

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'invalid_request' });
    expect(queries).toEqual([]);
  });
});
