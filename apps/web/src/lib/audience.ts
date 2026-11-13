// Who a scan's shoppers are drawn from, shaped for the Overview: the form the merchant reviews before
// shoppers are created, prefilled from the scan's suggestion, and the line that says who they were
// drawn from afterwards. See docs/plans/shopper-audience.md.
import {
  type AudienceFilters,
  type IncomeLevel,
  incomeLevels,
  maxAudienceAge,
  minAudienceAge,
  type ShopperAudience,
} from '@nullcommerce/shared';

export type Gender = NonNullable<AudienceFilters['gender']>;

// What the merchant has typed or picked. Empty means no filter for that field.
export type AudienceForm = {
  ageMin: string;
  ageMax: string;
  gender: '' | Gender;
  incomeFrom: '' | IncomeLevel;
  incomeTo: '' | IncomeLevel;
};

export type AudienceErrors = { age?: string; income?: string };

export const incomeLabels: Record<IncomeLevel, string> = {
  low: 'Low',
  lower_middle: 'Lower middle',
  middle: 'Middle',
  upper_middle: 'Upper middle',
  high: 'High',
};

export const genderLabels: Record<'' | Gender, string> = {
  '': 'Everyone',
  female: 'Women',
  male: 'Men',
};

// The form as it first appears: the scan's suggestion, or no filters when there is none.
export function audienceForm(suggestion: AudienceFilters | null): AudienceForm {
  const levels = suggestion?.incomeLevels;
  return {
    ageMin: suggestion?.age ? String(suggestion.age.min) : '',
    ageMax: suggestion?.age ? String(suggestion.age.max) : '',
    gender: suggestion?.gender ?? '',
    incomeFrom: levels?.[0] ?? '',
    incomeTo: levels?.at(-1) ?? '',
  };
}

const wholeAge = (typed: string) => {
  const trimmed = typed.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const age = Number(trimmed);
  return age >= minAudienceAge && age <= maxAudienceAge ? age : null;
};

// The filters to send, or what is wrong with the form. The API checks the same rules.
export function parseAudience(
  form: AudienceForm,
): { ok: true; audience: AudienceFilters } | { ok: false; errors: AudienceErrors } {
  const errors: AudienceErrors = {};

  let age: AudienceFilters['age'] = null;
  if (form.ageMin.trim() !== '' || form.ageMax.trim() !== '') {
    const min = wholeAge(form.ageMin);
    const max = wholeAge(form.ageMax);
    if (min === null || max === null) {
      errors.age = `Enter both ages as whole numbers from ${minAudienceAge} to ${maxAudienceAge}, or leave both empty for all adults.`;
    } else if (min > max) {
      errors.age = 'The first age must not be more than the second.';
    } else {
      age = { min, max };
    }
  }

  let levels: AudienceFilters['incomeLevels'] = null;
  if (form.incomeFrom !== '' || form.incomeTo !== '') {
    const from = form.incomeFrom === '' ? -1 : incomeLevels.indexOf(form.incomeFrom);
    const to = form.incomeTo === '' ? -1 : incomeLevels.indexOf(form.incomeTo);
    if (from === -1 || to === -1) {
      errors.income = 'Pick both income levels, or Any income.';
    } else if (from >= to) {
      errors.income = 'Pick at least two levels, lowest first, so budgets still cover every price.';
    } else {
      levels = incomeLevels.slice(from, to + 1);
    }
  }

  if (errors.age || errors.income) return { ok: false, errors };
  return { ok: true, audience: { age, gender: form.gender || null, incomeLevels: levels } };
}

// "ages 21–80, women, middle to high income": who the shoppers are, in a few words.
export function describeAudience({ age, gender, incomeLevels: levels }: AudienceFilters): string {
  const ages = age ? `ages ${age.min}–${age.max}` : 'all adult ages';
  const who = gender ? genderLabels[gender].toLowerCase() : 'everyone';
  const first = levels?.[0];
  const last = levels?.at(-1);
  const income =
    first && last
      ? `${incomeLabels[first].toLowerCase()} to ${incomeLabels[last].toLowerCase()} income`
      : 'any income';
  return `${ages}, ${who}, ${income}`;
}

const sameFilters = (a: AudienceFilters, b: AudienceFilters) =>
  JSON.stringify(a.age) === JSON.stringify(b.age) &&
  a.gender === b.gender &&
  JSON.stringify(a.incomeLevels) === JSON.stringify(b.incomeLevels);

const noFilters = ({ age, gender, incomeLevels: levels }: AudienceFilters) =>
  age === null && gender === null && levels === null;

// Who chose the audience the shoppers were drawn from, as the end of a sentence, or null when nobody
// narrowed anything. Unknown when the draw had to widen it, since what was asked for is not kept.
function chosenBy(used: ShopperAudience, suggestion: AudienceFilters | null): string | null {
  if (used.widened.length > 0) return null;
  if (suggestion && !noFilters(suggestion)) {
    return sameFilters(used, suggestion)
      ? "as we suggested from your store's pages and you kept it"
      : 'as you changed it from our suggestion';
  }
  return noFilters(used) ? null : 'as you set it';
}

// The full sentence on who a scan's shoppers were drawn from, wherever their counts are shown. It
// describes the simulated shoppers only: never present it as who the store's real customers are.
export function drawnFromText(used: ShopperAudience, suggestion: AudienceFilters | null): string {
  const by = chosenBy(used, suggestion);
  const note = widenedNote(used);
  return [
    `Drawn from ${describeAudience(used)}${by ? `, ${by}` : ''}.`,
    note,
    'This describes the simulated shoppers, not your real customers.',
  ]
    .filter(Boolean)
    .join(' ');
}

const widenedNames: Record<ShopperAudience['widened'][number], string> = {
  age: 'age range',
  incomeLevels: 'income levels',
};

// Why the shoppers are wider than the merchant asked, or null when they are not.
export function widenedNote({ widened }: ShopperAudience): string | null {
  if (widened.length === 0) return null;
  const names = widened.map((field) => widenedNames[field]).join(' and ');
  return `Too few shopper profiles matched, so we left out the ${names} you chose.`;
}
