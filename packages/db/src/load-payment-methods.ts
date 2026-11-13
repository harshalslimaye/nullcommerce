import {
  type PaymentMethodsBasis,
  type PaymentMethodsFile,
  paymentMethodsFileSchema,
} from '@nullcommerce/shared';
import { sql } from 'drizzle-orm';
import { v5 as uuidv5 } from 'uuid';
import type { Db } from './client';
import { countries } from './schema/countries';
import { paymentMethods } from './schema/payment-methods';

// Fixed, so the same country and method always give the same ids.
const idNamespace = '2b7e4f0a-3c1d-4e6b-9a8f-7d5c3b1e0f24';

// The ids are derived from what a row is, so loading the file again gives every row the same id for
// anything that later refers to it.
export const countryId = (iso: string) => uuidv5(`country:${iso}`, idNamespace);
export const paymentMethodId = (iso: string, code: string) => uuidv5(`${iso}:${code}`, idNamespace);

const regionNames = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });

// The English name of a country, e.g. `IN` to `India`. A code with no name is an error rather than
// a name.
export function countryName(iso: string) {
  const name = regionNames.of(iso);
  if (!name) throw new Error(`No country name for '${iso}'`);
  return name;
}

export type LoadReport = {
  dryRun: boolean;
  // Countries in the file, by how their list was made.
  countries: Record<PaymentMethodsBasis, number>;
  // In a dry run, how many rows would be written.
  methods: number;
  // Only when something was written: rows of this source removed before the new ones went in.
  deleted: number;
};

type CountryRow = typeof countries.$inferInsert;
type MethodRow = typeof paymentMethods.$inferInsert;

function toRows(file: PaymentMethodsFile) {
  const countryRows: CountryRow[] = [];
  const methodRows: MethodRow[] = [];

  for (const [iso, { basis, methods }] of Object.entries(file.countries)) {
    countryRows.push({
      id: countryId(iso),
      name: countryName(iso),
      iso,
      paymentMethodsBasis: basis,
    });
    methods.forEach((code, index) => {
      const method = file.methods[code];
      if (!method) throw new Error(`Unknown method '${code}'`); // the schema already rejects this
      methodRows.push({
        id: paymentMethodId(iso, code),
        countryId: countryId(iso),
        code,
        type: method.type,
        label: method.label,
        branded: method.branded,
        position: index + 1,
        source: file.source,
      });
    });
  }

  return { countryRows, methodRows };
}

// Loads the seed file. Every country is upserted by ISO code, and the rows of the file's source are
// replaced. Running it again with the same file leaves the tables as they were. The whole file is
// checked before anything is written, and the writes happen in one transaction, so a failure
// changes nothing. Countries are never deleted.
export async function loadPaymentMethods(
  db: Db,
  input: unknown,
  { dryRun = false }: { dryRun?: boolean } = {},
): Promise<LoadReport> {
  const parsed = paymentMethodsFileSchema.safeParse(input);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Invalid file:\n${issues.join('\n')}`);
  }
  const file = parsed.data;
  const { countryRows, methodRows } = toRows(file);

  const report: LoadReport = {
    dryRun,
    countries: { specific: 0, generic_fallback: 0, none: 0 },
    methods: methodRows.length,
    deleted: 0,
  };
  for (const row of countryRows) report.countries[row.paymentMethodsBasis] += 1;

  if (dryRun) return report;

  await db.transaction(async (tx) => {
    await tx
      .insert(countries)
      .values(countryRows)
      .onConflictDoUpdate({
        target: countries.iso,
        set: {
          name: sql`excluded.name`,
          paymentMethodsBasis: sql`excluded.payment_methods_basis`,
        },
      });

    const removed = await tx
      .delete(paymentMethods)
      .where(sql`${paymentMethods.source} = ${file.source}`)
      .returning({ id: paymentMethods.id });
    report.deleted = removed.length;

    if (methodRows.length > 0) await tx.insert(paymentMethods).values(methodRows);
  });

  return report;
}
