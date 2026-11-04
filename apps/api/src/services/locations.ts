import { type Db, schema } from '@nullcommerce/db';
import {
  countryIsoPattern,
  type ListLocationsQuery,
  type LocationFilter,
  maxTop,
} from '@nullcommerce/shared';
import { and, asc, eq, isNotNull, isNull, ne, type SQL, sql } from 'drizzle-orm';

const { countries, locations } = schema;

const isWholeNumber = (value: number, min: number, max = Number.POSITIVE_INFINITY) =>
  Number.isInteger(value) && value >= min && value <= max;

const columns = {
  country: countries.iso,
  city: locations.city,
  postalCode: locations.postalCode,
  source: locations.source,
};

function condition(filter: LocationFilter): SQL {
  if (filter.field === 'region') {
    const { operator, value } = filter;
    if (value === null) {
      return operator === 'eq' ? isNull(locations.region) : isNotNull(locations.region);
    }
    // `is distinct from`, so that a location with no region counts as different.
    return operator === 'eq'
      ? eq(locations.region, value)
      : sql`${locations.region} is distinct from ${value}`;
  }

  const { field, operator, value } = filter;
  return operator === 'eq' ? eq(columns[field], value) : ne(columns[field], value);
}

// A row as the API returns it: the country's ISO code instead of its id.
const row = {
  id: locations.id,
  country: countries.iso,
  city: locations.city,
  region: locations.region,
  postalCode: locations.postalCode,
  source: locations.source,
};

// Real city, region and postal code rows for each country. Read-only, and the persona builder calls
// `forCountry` in-process. Invalid arguments are programmer errors, so they throw.
export function createLocations(db: Db) {
  return {
    // One page of the locations matching all the comparisons given, ordered by country, city and
    // postal code. Postal codes are unique within a country, so pages neither overlap nor skip a
    // location. With no comparisons, every location.
    async list({ filters, top, skip }: ListLocationsQuery) {
      if (!isWholeNumber(top, 0, maxTop)) throw new RangeError(`top must be 0 to ${maxTop}`);
      if (!isWholeNumber(skip, 0)) throw new RangeError('skip must be 0 or more');

      return db
        .select(row)
        .from(locations)
        .innerJoin(countries, eq(locations.countryId, countries.id))
        .where(and(...filters.map(condition)))
        .orderBy(asc(countries.iso), asc(locations.city), asc(locations.postalCode))
        .limit(top)
        .offset(skip);
    },

    // Every location in one country, in the same order. An unknown country has none, so no personas
    // can be created for it.
    async forCountry(iso: string) {
      if (!countryIsoPattern.test(iso)) throw new RangeError(`Not an ISO country code: ${iso}`);

      return db
        .select(row)
        .from(locations)
        .innerJoin(countries, eq(locations.countryId, countries.id))
        .where(eq(countries.iso, iso))
        .orderBy(asc(locations.city), asc(locations.postalCode));
    },
  };
}

export type LocationService = ReturnType<typeof createLocations>;
