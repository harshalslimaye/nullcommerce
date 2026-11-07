import { describe, expect, test } from 'bun:test';
import { defaultTop, type ListTemplatesQuery, maxTop } from '@nullcommerce/shared';
import { createApp } from '../../src/app';
import { stubApp, stubServices } from '../helpers/app';

const path = '/rest/v01/templates';

// An app whose template service records the queries it is asked for.
const recordingApp = () => {
  const queries: ListTemplatesQuery[] = [];
  const app = createApp({
    ...stubServices,
    templates: {
      ...stubServices.templates,
      async list(query) {
        queries.push(query);
        return [];
      },
    },
  });

  return { app, queries };
};

const withFilter = (filter: string) => `${path}?$filter=${encodeURIComponent(filter)}`;

describe('GET /templates', () => {
  test('returns the service result with 200', async () => {
    const res = await stubApp().request(path);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([]);
  });

  test('passes no filters to the service when $filter is absent or empty', async () => {
    const { app, queries } = recordingApp();

    await app.request(path);
    await app.request(`${path}?$filter=`);

    const everything = { filters: [], top: defaultTop, skip: 0 };

    expect(queries).toEqual([everything, everything]);
  });

  test('passes the parsed $filter to the service', async () => {
    const { app, queries } = recordingApp();

    await app.request(
      withFilter(
        "age ge 25 and age le 40 and gender eq 'female' and incomeLevel eq 'upper_middle'",
      ),
    );

    expect(queries).toEqual([
      {
        filters: [
          { field: 'age', operator: 'ge', value: 25 },
          { field: 'age', operator: 'le', value: 40 },
          { field: 'gender', operator: 'eq', value: 'female' },
          { field: 'incomeLevel', operator: 'eq', value: 'upper_middle' },
        ],
        top: defaultTop,
        skip: 0,
      },
    ]);
  });

  test('accepts an unencoded $filter, as a browser or curl sends it', async () => {
    const { app, queries } = recordingApp();

    const res = await app.request(`${path}?$filter=age%20ge%2025`);

    expect(res.status).toBe(200);
    expect(queries).toEqual([
      { filters: [{ field: 'age', operator: 'ge', value: 25 }], top: defaultTop, skip: 0 },
    ]);
  });

  test('passes $top and $skip to the service', async () => {
    const { app, queries } = recordingApp();

    await app.request(`${path}?$top=25&$skip=50`);
    await app.request(`${path}?$filter=${encodeURIComponent('age ge 30')}&$top=0`);

    expect(queries).toMatchObject([
      { filters: [], top: 25, skip: 50 },
      { filters: [{ field: 'age' }], top: 0, skip: 0 },
    ]);
  });

  test.each([
    ['an unknown parameter', 'city=Pune'],
    ['an unsupported OData option', '$orderby=age'],
    ['a $top above the maximum', `$top=${maxTop + 1}`],
    ['a negative $top', '$top=-1'],
    ['a $top that is not a number', '$top=abc'],
    ['a negative $skip', '$skip=-5'],
    ['a $skip that is not a number', '$skip=1.5'],
    ['an unknown property', `$filter=${encodeURIComponent('height gt 3')}`],
    ['a value that is not a whole number', `$filter=${encodeURIComponent('age ge 25.5')}`],
    ['an unknown enum value', `$filter=${encodeURIComponent("gender eq 'robot'")}`],
    ['or', `$filter=${encodeURIComponent('age ge 25 or age le 40')}`],
    ['a dangling and', `$filter=${encodeURIComponent('age ge 25 and')}`],
  ])('rejects %s without asking the service', async (_, query) => {
    const { app, queries } = recordingApp();

    const res = await app.request(`${path}?${query}`);

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'invalid_request' });
    expect(queries).toEqual([]);
  });
});
