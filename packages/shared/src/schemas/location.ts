import { z } from 'zod';
import { countryIsoPattern } from './payment';

// The rules for each supported country. A country needs an entry here before its locations can be
// loaded. A Map, because country codes are upper case, which the naming lint rejects as object keys.
export const locationCountries: ReadonlyMap<
  string,
  { postalCodePattern: RegExp; regionRequired: boolean }
> = new Map([['IN', { postalCodePattern: /^[1-9][0-9]{5}$/, regionRequired: true }]]);

const iso = z.string().regex(countryIsoPattern);
const text = z.string().trim().min(1);

// A real city, region and postal code, as the API returns it. A row says a place exists, not that
// a store's customers live there or that a store delivers there.
export const locationSchema = z.strictObject({
  id: z.uuid(),
  country: iso,
  city: text,
  // The state or province. Null where the country has none.
  region: text.nullable(),
  postalCode: text,
  source: text,
});

// The seed file that `db:load-locations` loads. A city's entry is the one place its details are
// written, so they cannot differ between its postal codes. `region` must be present, even when null,
// so that leaving it out by mistake is an error.
export const locationsFileSchema = z
  .strictObject({
    source: text,
    note: text,
    countries: z.record(
      iso,
      z.strictObject({
        cities: z.array(
          z.strictObject({
            name: text,
            region: text.nullable(),
            postal_codes: z.array(text),
          }),
        ),
      }),
    ),
  })
  .superRefine((file, ctx) => {
    for (const [country, { cities }] of Object.entries(file.countries)) {
      const path = ['countries', country];
      const rules = locationCountries.get(country);
      if (!rules) {
        ctx.addIssue({ code: 'custom', message: 'Not a supported country', path });
      }
      if (cities.length === 0) {
        ctx.addIssue({ code: 'custom', message: 'Has no cities', path });
      }

      const seen = new Set<string>();
      const postalCodes = new Set<string>();

      cities.forEach((city, index) => {
        const cityPath = [...path, 'cities', index];
        // Names repeat across states, so a city is its name and region together.
        const key = `${city.region}|${city.name}`;
        if (seen.has(key)) {
          ctx.addIssue({ code: 'custom', message: 'Lists a city twice', path: cityPath });
        }
        seen.add(key);

        if (rules?.regionRequired && city.region === null) {
          ctx.addIssue({ code: 'custom', message: 'Needs a region', path: cityPath });
        }
        if (city.postal_codes.length === 0) {
          ctx.addIssue({ code: 'custom', message: 'Has no postal codes', path: cityPath });
        }

        for (const code of city.postal_codes) {
          if (rules && !rules.postalCodePattern.test(code)) {
            ctx.addIssue({
              code: 'custom',
              message: `Malformed postal code '${code}'`,
              path: cityPath,
            });
          }
          if (postalCodes.has(code)) {
            ctx.addIssue({
              code: 'custom',
              message: `Lists postal code '${code}' twice`,
              path: cityPath,
            });
          }
          postalCodes.add(code);
        }
      });
    }
  });

export type Location = z.infer<typeof locationSchema>;
export type LocationsFile = z.infer<typeof locationsFileSchema>;
