import { type LocationsFile, locationsFileSchema } from '@nullcommerce/shared';
import { eq, inArray } from 'drizzle-orm';
import { v5 as uuidv5 } from 'uuid';
import type { Db } from './client';
import { countries } from './schema/countries';
import { locations } from './schema/locations';

// Fixed, so the same country and postal code always give the same id.
const idNamespace = '8d3a6c1e-5f27-4b90-a1c4-6e2f9b7d0c35';

const batchSize = 1000;

// The id is derived from what a row is, so loading the file again gives every row the same id.
export const locationId = (iso: string, postalCode: string) =>
  uuidv5(`${iso}:${postalCode}`, idNamespace);

export type LoadReport = {
  dryRun: boolean;
  countries: number;
  cities: number;
  // In a dry run, how many rows would be written.
  locations: number;
  // Only when something was written: rows of this source removed before the new ones went in.
  deleted: number;
};

type Row = Omit<typeof locations.$inferInsert, 'countryId'> & { iso: string };

function toRows(file: LocationsFile) {
  const rows: Row[] = [];

  for (const [iso, { cities }] of Object.entries(file.countries)) {
    for (const city of cities) {
      for (const postalCode of city.postal_codes) {
        rows.push({
          id: locationId(iso, postalCode),
          iso,
          city: city.name,
          region: city.region,
          postalCode,
          source: file.source,
        });
      }
    }
  }

  return rows;
}

// Loads the seed file, replacing the rows of the file's source. Running it again with the same file
// leaves the table as it was. The whole file is checked before anything is written, and the writes
// happen in one transaction, so a failure changes nothing. Every country must already be loaded with
// a payment methods list made for it. This loader never adds, changes or deletes a country.
export async function loadLocations(
  db: Db,
  input: unknown,
  { dryRun = false }: { dryRun?: boolean } = {},
): Promise<LoadReport> {
  const parsed = locationsFileSchema.safeParse(input);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Invalid file:\n${issues.join('\n')}`);
  }
  const file = parsed.data;
  const rows = toRows(file);
  const isos = Object.keys(file.countries);

  const report: LoadReport = {
    dryRun,
    countries: isos.length,
    cities: Object.values(file.countries).reduce((sum, { cities }) => sum + cities.length, 0),
    locations: rows.length,
    deleted: 0,
  };

  if (dryRun) return report;

  await db.transaction(async (tx) => {
    const saved =
      isos.length > 0
        ? await tx
            .select({
              id: countries.id,
              iso: countries.iso,
              basis: countries.paymentMethodsBasis,
            })
            .from(countries)
            .where(inArray(countries.iso, isos))
        : [];
    const byIso = new Map(saved.map((country) => [country.iso, country]));

    for (const iso of isos) {
      const country = byIso.get(iso);
      if (!country) {
        throw new Error(`Country '${iso}' is not loaded. Run db:load-payment-methods first.`);
      }
      if (country.basis !== 'specific') {
        throw new Error(`Country '${iso}' has no payment methods list made for it`);
      }
    }

    const removed = await tx
      .delete(locations)
      .where(eq(locations.source, file.source))
      .returning({ id: locations.id });
    report.deleted = removed.length;

    for (let start = 0; start < rows.length; start += batchSize) {
      await tx.insert(locations).values(
        rows.slice(start, start + batchSize).map(({ iso, ...row }) => ({
          ...row,
          countryId: byIso.get(iso)?.id ?? '',
        })),
      );
    }
  });

  return report;
}
