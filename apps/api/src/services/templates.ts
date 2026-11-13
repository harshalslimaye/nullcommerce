import { type Db, schema } from '@nullcommerce/db';
import {
  type AudienceFilters,
  type ComparisonOperator,
  type ListTemplatesQuery,
  maxPersonaCount,
  type ShopperAudience,
  type TemplateFilter,
  widenableAudienceFields,
} from '@nullcommerce/shared';
import {
  and,
  asc,
  count as countRows,
  eq,
  gt,
  gte,
  inArray,
  lt,
  lte,
  ne,
  type SQLWrapper,
  sql,
} from 'drizzle-orm';

const { templates } = schema;

const columns = {
  age: templates.age,
  children: templates.children,
  gender: templates.gender,
  maritalStatus: templates.maritalStatus,
  incomeLevel: templates.incomeLevel,
};

const comparators: Record<ComparisonOperator, (column: SQLWrapper, value: unknown) => SQLWrapper> =
  { eq, ne, gt, ge: gte, lt, le: lte };

const condition = ({ field, operator, value }: TemplateFilter) =>
  comparators[operator](columns[field], value);

// The filters a scan's audience puts on the draw. Any that is null is left out.
const audienceConditions = (audience: AudienceFilters | null) => [
  audience?.age
    ? and(gte(templates.age, audience.age.min), lte(templates.age, audience.age.max))
    : undefined,
  audience?.gender ? eq(templates.gender, audience.gender) : undefined,
  audience?.incomeLevels ? inArray(templates.incomeLevel, audience.incomeLevels) : undefined,
];

// The audiences to fall back to, each wider than the last: without the age range, then without the
// income levels too. Empty when there is nothing to widen.
const widerAudiences = (audience: AudienceFilters | null): AudienceFilters[] => {
  if (!audience) return [];
  const withoutAge = { ...audience, age: null };
  return [withoutAge, { ...withoutAge, incomeLevels: null }];
};

export type PickedTemplates = {
  templates: (typeof templates.$inferSelect)[];
  // The audience the draw used: the one asked for, or a wider one. Null for no filter at all.
  audience: AudienceFilters | null;
  // The filters dropped because too few templates matched.
  widened: ShopperAudience['widened'];
};

// The library of shopper templates. Read-only: templates are not changed through the API.
export function createTemplates(db: Db) {
  return {
    // One page of the templates matching all the comparisons given, youngest first. The order is
    // total (age, then id), so pages neither overlap nor skip a template.
    async list({ filters, top, skip }: ListTemplatesQuery) {
      return db
        .select()
        .from(templates)
        .where(and(...filters.map(condition)))
        .orderBy(asc(templates.age), asc(templates.id))
        .limit(top)
        .offset(skip);
    },

    // Chooses `count` templates for a scan's shoppers from those inside the audience, the same ones
    // for the same arguments. Never repeats a template.
    //
    // When fewer than `count` templates match, the audience is widened rather than failing: first the
    // age range is dropped, then the income levels. Gender is never widened, because it is narrowed
    // only when the store itself says who it is for. `audience` is what the draw actually used and
    // `widened` what was dropped, so the merchant can be told. Returns fewer than `count` only when
    // even the widest audience has fewer.
    async pick({
      count,
      seed,
      audience = null,
    }: {
      count: number;
      seed: string;
      audience?: AudienceFilters | null;
    }): Promise<PickedTemplates> {
      if (!Number.isInteger(count) || count < 0 || count > maxPersonaCount) {
        throw new RangeError(`count must be 0 to ${maxPersonaCount}`);
      }
      if (seed.trim() === '') throw new RangeError('seed must not be empty');

      let used = audience;
      for (const wider of widerAudiences(audience)) {
        const [matching] = await db
          .select({ total: countRows() })
          .from(templates)
          .where(and(...audienceConditions(used)));
        if ((matching?.total ?? 0) >= count) break;
        used = wider;
      }

      const rows = await db
        .select()
        .from(templates)
        .where(and(...audienceConditions(used)))
        .orderBy(sql`md5(${templates.id}::text || ${seed})`, asc(templates.id))
        .limit(count);

      const widened = widenableAudienceFields.filter(
        (field) => audience?.[field] && !used?.[field],
      );
      return { templates: rows, audience: used, widened };
    },

    // The templates with these ids. Leaves out any id that no longer has a template.
    async byIds(ids: string[]) {
      return db.select().from(templates).where(inArray(templates.id, ids));
    },
  };
}

export type TemplateService = ReturnType<typeof createTemplates>;
