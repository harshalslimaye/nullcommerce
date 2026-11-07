import { type Db, schema } from '@nullcommerce/db';
import {
  type ComparisonOperator,
  type ListTemplatesQuery,
  maxPersonaCount,
  type TemplateFilter,
} from '@nullcommerce/shared';
import { and, asc, eq, gt, gte, inArray, lt, lte, ne, type SQLWrapper, sql } from 'drizzle-orm';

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

    // Chooses `count` templates for a scan's shoppers, the same ones for the same arguments. Never
    // repeats a template, and returns fewer than `count` if the table has fewer.
    async pick({ count, seed }: { count: number; seed: string }) {
      if (!Number.isInteger(count) || count < 0 || count > maxPersonaCount) {
        throw new RangeError(`count must be 0 to ${maxPersonaCount}`);
      }
      if (seed.trim() === '') throw new RangeError('seed must not be empty');

      return db
        .select()
        .from(templates)
        .orderBy(sql`md5(${templates.id}::text || ${seed})`, asc(templates.id))
        .limit(count);
    },

    // The templates with these ids. Leaves out any id that no longer has a template.
    async byIds(ids: string[]) {
      return db.select().from(templates).where(inArray(templates.id, ids));
    },
  };
}

export type TemplateService = ReturnType<typeof createTemplates>;
