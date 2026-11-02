import { type Db, schema } from '@nullcommerce/db';
import {
  countryIsoPattern,
  type ListPaymentMethodsQuery,
  maxTop,
  type PaymentMethodFilter,
} from '@nullcommerce/shared';
import { and, asc, eq, ne, type SQL } from 'drizzle-orm';

const { countries, paymentMethods } = schema;

const isWholeNumber = (value: number, min: number, max = Number.POSITIVE_INFINITY) =>
  Number.isInteger(value) && value >= min && value <= max;

const columns = {
  country: countries.iso,
  code: paymentMethods.code,
  type: paymentMethods.type,
  branded: paymentMethods.branded,
  source: paymentMethods.source,
};

const condition = ({ field, operator, value }: PaymentMethodFilter): SQL =>
  operator === 'eq' ? eq(columns[field], value) : ne(columns[field], value);

// A row as the API returns it: the country's ISO code instead of its id.
const row = {
  id: paymentMethods.id,
  country: countries.iso,
  code: paymentMethods.code,
  type: paymentMethods.type,
  label: paymentMethods.label,
  branded: paymentMethods.branded,
  position: paymentMethods.position,
  source: paymentMethods.source,
};

// The candidate payment methods for each country. Read-only, and the persona builder calls
// `forCountry` in-process. Invalid arguments are programmer errors, so they throw.
export function createPaymentMethods(db: Db) {
  return {
    // One page of the methods matching all the comparisons given, ordered by country and position
    // so that pages neither overlap nor skip a method. With no comparisons, every method.
    async list({ filters, top, skip }: ListPaymentMethodsQuery) {
      if (!isWholeNumber(top, 0, maxTop)) throw new RangeError(`top must be 0 to ${maxTop}`);
      if (!isWholeNumber(skip, 0)) throw new RangeError('skip must be 0 or more');

      return db
        .select(row)
        .from(paymentMethods)
        .innerJoin(countries, eq(paymentMethods.countryId, countries.id))
        .where(and(...filters.map(condition)))
        .orderBy(asc(countries.iso), asc(paymentMethods.position))
        .limit(top)
        .offset(skip);
    },

    // How a country's list was made, and its methods in order. An unknown country has none, so a
    // shopper there has no payment preference.
    async forCountry(iso: string) {
      if (!countryIsoPattern.test(iso)) throw new RangeError(`Not an ISO country code: ${iso}`);

      const [country] = await db
        .select({ id: countries.id, basis: countries.paymentMethodsBasis })
        .from(countries)
        .where(eq(countries.iso, iso));
      if (!country) return { basis: 'none' as const, methods: [] };

      const methods = await db
        .select(row)
        .from(paymentMethods)
        .innerJoin(countries, eq(paymentMethods.countryId, countries.id))
        .where(eq(paymentMethods.countryId, country.id))
        .orderBy(asc(paymentMethods.position));

      return { basis: country.basis, methods };
    },
  };
}

export type PaymentMethodService = ReturnType<typeof createPaymentMethods>;
