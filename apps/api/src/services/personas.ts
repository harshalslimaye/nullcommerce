import type { PersonaWriterAgent } from '@nullcommerce/ai';
import { type Db, schema } from '@nullcommerce/db';
import {
  type Audience,
  type AudienceFilters,
  type CreatePersonasRequest,
  type DeviceType,
  incomeLevels,
  locationCountries,
  readPersona,
  readProfile,
  type Sentiment,
  sentiments,
} from '@nullcommerce/shared';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { buildPersona } from '../lib/description';
import {
  createSeededFaker,
  type DrawFactsInput,
  drawDeviceTypes,
  drawFacts,
  fakerRandom,
  pricedCategories,
} from '../lib/draw-persona';
import { pickOne } from '../lib/random';
import type { LocationService } from './locations';
import type { PaymentMethodService } from './payment-methods';
import type { ReviewService } from './reviews';
import type { TemplateService } from './templates';

const { personas, scans } = schema;

// At most this many model calls at a time, for one scan.
const maxConcurrentWriters = 3;

export type PersonaServiceOptions = {
  locations: Pick<LocationService, 'forCountry'>;
  paymentMethods: Pick<PaymentMethodService, 'forCountry'>;
  reviews: Pick<ReviewService, 'pick'>;
  templates: Pick<TemplateService, 'pick' | 'byIds'>;
  // Missing when no model key is set, in which case no personas are created.
  writePersona?: PersonaWriterAgent;
  // Receives each background run once started. Tests use it to wait for the run to finish.
  background?: (run: Promise<void>) => void;
};

export type CreatePersonasError =
  | 'not_found'
  | 'scan_not_ready'
  | 'model_unavailable'
  | 'country_required'
  | 'unsupported_country'
  | 'no_priced_categories'
  | 'data_unavailable';

// Background runs save each shopper's failure, so anything reaching here is unexpected (e.g. the
// database is down). Logged so it does not crash the server.
const logBackground = (run: Promise<void>) => {
  run.catch((error) => console.error('Persona background run failed', error));
};

// Runs `work` on every item, with at most `limit` running at once.
async function forEachLimited<T>(
  items: readonly T[],
  limit: number,
  work: (item: T) => Promise<void>,
) {
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const item = items[next] as T;
      next += 1;
      await work(item);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

// How many reviews of each sentiment a shopper gets: one negative, one positive and one of any
// sentiment. Picked by count, so the third can never repeat one of the others.
export function reviewCounts(thirdSentiment: Sentiment): Record<Sentiment, number> {
  const counts: Record<Sentiment, number> = { negative: 1, neutral: 0, positive: 1 };
  counts[thirdSentiment] += 1;
  return counts;
}

// The simulated shoppers of a scan. Rows are saved as loading in the response, then each shopper's
// facts are drawn and its prose written in the background, so one failed shopper loses only itself.
// A shopper left loading by a server restart is failed at startup (see lib/recover.ts), as a scan is.
// Saved documents may be an older version; the API always returns the current one.
const asCurrentVersion = (row: typeof personas.$inferSelect) => ({
  ...row,
  persona: row.persona ? readPersona(row.persona) : null,
});

// The filters of a suggested audience, without its reason and pages.
const audienceFilters = ({ age, gender, incomeLevels: levels }: Audience): AudienceFilters => ({
  age,
  gender,
  incomeLevels: levels,
});

const noFilters: AudienceFilters = { age: null, gender: null, incomeLevels: null };

export function createPersonas(
  db: Db,
  {
    locations,
    paymentMethods,
    reviews,
    templates,
    writePersona,
    background = logBackground,
  }: PersonaServiceOptions,
) {
  // Finishes a shopper, but only one still loading: a late result never overwrites a finished one.
  const finish = (id: string, values: Partial<typeof personas.$inferInsert>) =>
    db
      .update(personas)
      .set(values)
      .where(and(eq(personas.id, id), eq(personas.status, 'loading')));

  type Shared = Omit<DrawFactsInput, 'template' | 'deviceType'> & {
    write: PersonaWriterAgent;
  };

  const pickReviews = async (seed: string, third: Sentiment) => {
    const counts = reviewCounts(third);
    const picked = await Promise.all(
      sentiments.map((sentiment) =>
        reviews.pick({ sentiment, category: null, count: counts[sentiment], seed }),
      ),
    );
    return picked.flat().map(({ text, sentiment }) => ({ text, sentiment }));
  };

  // Draws, writes and saves one shopper. Any error fails only this shopper, with its reason.
  const writeOne = async (
    id: string,
    template: DrawFactsInput['template'],
    deviceType: DeviceType,
    { write, ...shared }: Shared,
  ) => {
    try {
      const faker = createSeededFaker(shared.country, id);
      const facts = drawFacts({ ...shared, template, deviceType }, faker);
      const third = pickOne(sentiments, fakerRandom(faker));
      const output = await write({ facts, reviews: await pickReviews(id, third) });
      const { persona, description } = buildPersona(facts, output);

      await finish(id, { status: 'ready', persona, description });
    } catch (error) {
      await finish(id, {
        status: 'failed',
        errorKind: 'writing_failed',
        errorMessage: error instanceof Error ? error.message : String(error),
        failedAt: new Date(),
      });
    }
  };

  return {
    // Saves `count` shoppers as loading and starts writing them, or says why it cannot. Nothing is
    // created when it cannot. The scan stays locked until the rows are saved, so two requests can't
    // both create personas for one scan.
    //
    // A scan gets its shoppers only once. A later request writes its failed shoppers again and ignores
    // `count`, and does nothing when none failed. A shopper still loading is left alone.
    async create(
      scanId: string,
      { country: requested, count, audience: requestedAudience }: CreatePersonasRequest,
    ) {
      const started = await db.transaction(async (tx) => {
        const fail = (error: CreatePersonasError) => ({ ok: false as const, error });

        const [scan] = await tx.select().from(scans).where(eq(scans.id, scanId)).for('update');
        if (!scan) return fail('not_found');
        if (scan.status !== 'ready' || !scan.profile) return fail('scan_not_ready');

        const existing = await tx
          .select()
          .from(personas)
          .where(eq(personas.scanId, scanId))
          .orderBy(asc(personas.id));
        const failed = existing.filter(({ status }) => status === 'failed');
        const isRetry = failed.length > 0;
        if (existing.length > 0 && !isRetry) {
          return { ok: true as const, personas: existing, run: null };
        }
        if (!writePersona) return fail('model_unavailable');

        const { market, categories: allCategories, audience } = readProfile(scan.profile);
        // Every shopper of a scan has one country, so a retry follows those already finished.
        const finished = existing.flatMap(({ persona }) => (persona ? [persona] : []));
        const country = finished[0]?.identity.country ?? requested ?? market.country;
        if (!country) return fail('country_required');
        if (!locationCountries.has(country)) return fail('unsupported_country');

        const categories = pricedCategories(allCategories);
        if (categories.length === 0 || !market.currency) return fail('no_priced_categories');

        const wanted = isRetry ? failed.length : count;
        // The merchant's audience, else the one the scan suggested, else no filter. A retry draws
        // nothing new: it rewrites each failed shopper from its own template, with the audience saved
        // when the shoppers were first created.
        const [drawn, locationRows, methods] = await Promise.all([
          isRetry
            ? templates
                .byIds(failed.flatMap(({ templateId }) => templateId ?? []))
                .then((rows) => ({ templates: rows, shopperAudience: scan.shopperAudience }))
            : templates
                .pick({
                  count,
                  seed: scanId,
                  audience: requestedAudience ?? (audience ? audienceFilters(audience) : null),
                })
                .then(({ templates: rows, audience: used, widened }) => ({
                  templates: rows,
                  shopperAudience: { ...(used ?? noFilters), widened },
                })),
          locations.forCountry(country),
          paymentMethods.forCountry(country),
        ]);
        const { templates: picked, shopperAudience } = drawn;
        if (picked.length < wanted || locationRows.length === 0 || methods.methods.length === 0) {
          return fail('data_unavailable');
        }
        if (!isRetry) {
          await tx.update(scans).set({ shopperAudience }).where(eq(scans.id, scanId));
        }

        const saved = isRetry
          ? await tx
              .update(personas)
              .set({ status: 'loading', errorKind: null, errorMessage: null, failedAt: null })
              .where(
                inArray(
                  personas.id,
                  failed.map(({ id }) => id),
                ),
              )
              .returning()
          : await tx
              .insert(personas)
              .values(picked.map((template) => ({ scanId, templateId: template.id })))
              .returning();

        const byId = new Map(picked.map((template) => [template.id, template]));
        const devices = drawDeviceTypes(
          saved.length,
          fakerRandom(createSeededFaker(country, scanId)),
          finished.map(({ digital_behavior }) => digital_behavior.device_type),
        );

        const untouched = existing.filter(({ id }) => !saved.some((row) => row.id === id));

        return {
          ok: true as const,
          personas: [...untouched, ...saved].sort((a, b) => a.id.localeCompare(b.id)),
          run: {
            work: saved.map((persona, index) => ({
              id: persona.id,
              template: byId.get(persona.templateId ?? '') as DrawFactsInput['template'],
              deviceType: devices[index] as DeviceType,
            })),
            shared: {
              write: writePersona,
              country,
              currency: market.currency,
              categories,
              locations: locationRows,
              paymentMethods: methods.methods,
              // Budgets are split over the income levels the shoppers were drawn from. A scan whose
              // shoppers were created before audiences existed has none saved: every level.
              incomeLevels: shopperAudience?.incomeLevels ?? incomeLevels,
            },
          },
        };
      });

      if (!started.ok) return started;

      // After the commit, so a run never sees rows that were rolled back.
      const { run } = started;
      if (run) {
        background(
          forEachLimited(run.work, maxConcurrentWriters, ({ id, template, deviceType }) =>
            writeOne(id, template, deviceType, run.shared),
          ),
        );
      }

      return { ok: true as const, personas: started.personas };
    },

    // A scan's shoppers ordered by id, so the list is stable. Null when no scan has this id.
    async listForScan(scanId: string) {
      const [scan] = await db.select({ id: scans.id }).from(scans).where(eq(scans.id, scanId));
      if (!scan) return null;

      const rows = await db
        .select()
        .from(personas)
        .where(eq(personas.scanId, scanId))
        .orderBy(asc(personas.id));
      return rows.map(asCurrentVersion);
    },

    // Null when no persona has this id.
    async get(id: string) {
      const [persona] = await db.select().from(personas).where(eq(personas.id, id));
      return persona ? asCurrentVersion(persona) : null;
    },
  };
}

export type PersonaService = ReturnType<typeof createPersonas>;
