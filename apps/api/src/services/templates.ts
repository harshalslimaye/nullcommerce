import { type Db, schema } from '@nullcommerce/db';
import type { ComparisonOperator, ListTemplatesQuery, TemplateFilter } from '@nullcommerce/shared';
import { and, asc, eq, gt, gte, lt, lte, ne, type SQLWrapper } from 'drizzle-orm';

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
    // Every template matching all the comparisons given, youngest first. With none, every template.
    async list({ filters }: ListTemplatesQuery) {
      return db
        .select()
        .from(templates)
        .where(and(...filters.map(condition)))
        .orderBy(asc(templates.age), asc(templates.id));
    },
  };
}

export type TemplateService = ReturnType<typeof createTemplates>;
