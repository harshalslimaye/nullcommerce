import { describe, expect, test } from 'vitest';
import {
  type AudienceForm,
  audienceForm,
  describeAudience,
  drawnFromText,
  parseAudience,
  widenedNote,
} from '../../src/lib/audience';

const empty: AudienceForm = { ageMin: '', ageMax: '', gender: '', incomeFrom: '', incomeTo: '' };
const everyone = { age: null, gender: null, incomeLevels: null };

const parse = (changes: Partial<AudienceForm>) => parseAudience({ ...empty, ...changes });

describe('audienceForm', () => {
  test('starts empty without a suggestion', () => {
    expect(audienceForm(null)).toEqual(empty);
  });

  test('starts from the scan’s suggestion', () => {
    expect(
      audienceForm({
        age: { min: 21, max: 80 },
        gender: 'female',
        incomeLevels: ['middle', 'upper_middle', 'high'],
      }),
    ).toEqual({
      ageMin: '21',
      ageMax: '80',
      gender: 'female',
      incomeFrom: 'middle',
      incomeTo: 'high',
    });
  });
});

describe('parseAudience', () => {
  test('sends no filters for an empty form', () => {
    expect(parseAudience(empty)).toEqual({ ok: true, audience: everyone });
  });

  test('sends every filter that is filled in', () => {
    expect(
      parse({
        ageMin: ' 25 ',
        ageMax: '45',
        gender: 'male',
        incomeFrom: 'lower_middle',
        incomeTo: 'upper_middle',
      }),
    ).toEqual({
      ok: true,
      audience: {
        age: { min: 25, max: 45 },
        gender: 'male',
        incomeLevels: ['lower_middle', 'middle', 'upper_middle'],
      },
    });
  });

  test('lets the merchant set a narrow age range', () => {
    expect(parse({ ageMin: '30', ageMax: '30' })).toMatchObject({
      ok: true,
      audience: { age: { min: 30, max: 30 } },
    });
  });

  test.each([
    ['only one age', { ageMin: '25' }],
    ['an age under 18', { ageMin: '16', ageMax: '40' }],
    ['an age over 80', { ageMin: '30', ageMax: '85' }],
    ['a fraction', { ageMin: '20.5', ageMax: '40' }],
    ['ages out of order', { ageMin: '50', ageMax: '30' }],
  ])('refuses %s', (_, changes) => {
    const result = parse(changes);

    expect(result.ok).toBe(false);
    expect(!result.ok && result.errors.age).toBeTypeOf('string');
  });

  test.each([
    ['only one income level', { incomeFrom: 'middle' as const }],
    ['a single level', { incomeFrom: 'high' as const, incomeTo: 'high' as const }],
    ['levels out of order', { incomeFrom: 'high' as const, incomeTo: 'low' as const }],
  ])('refuses %s', (_, changes) => {
    const result = parse(changes);

    expect(result.ok).toBe(false);
    expect(!result.ok && result.errors.income).toBeTypeOf('string');
  });
});

describe('describeAudience', () => {
  test('describes no filters', () => {
    expect(describeAudience(everyone)).toBe('all adult ages, everyone, any income');
  });

  test('describes each filter', () => {
    expect(
      describeAudience({
        age: { min: 21, max: 80 },
        gender: 'female',
        incomeLevels: ['middle', 'upper_middle', 'high'],
      }),
    ).toBe('ages 21–80, women, middle to high income');
  });
});

describe('drawnFromText', () => {
  const watches = {
    age: null,
    gender: null,
    incomeLevels: ['middle', 'upper_middle', 'high'] as ('middle' | 'upper_middle' | 'high')[],
  };
  const disclaimer = 'This describes the simulated shoppers, not your real customers.';

  test('says the merchant kept the suggestion', () => {
    expect(drawnFromText({ ...watches, widened: [] }, watches)).toBe(
      `Drawn from all adult ages, everyone, middle to high income, as we suggested from your store's pages and you kept it. ${disclaimer}`,
    );
  });

  test('says the merchant changed the suggestion', () => {
    expect(
      drawnFromText({ ...watches, age: { min: 25, max: 45 }, widened: [] }, watches),
    ).toContain('as you changed it from our suggestion.');
  });

  test('says the merchant set it when there was no suggestion', () => {
    expect(drawnFromText({ ...watches, widened: [] }, null)).toContain(', as you set it.');
  });

  test('says nothing about who chose it when nothing was narrowed', () => {
    expect(drawnFromText({ ...everyone, widened: [] }, null)).toBe(
      `Drawn from all adult ages, everyone, any income. ${disclaimer}`,
    );
  });

  test('explains a widened draw instead of who chose it', () => {
    expect(drawnFromText({ ...everyone, widened: ['incomeLevels'] }, watches)).toBe(
      `Drawn from all adult ages, everyone, any income. Too few shopper profiles matched, so we left out the income levels you chose. ${disclaimer}`,
    );
  });
});

describe('widenedNote', () => {
  test('says nothing when nothing was widened', () => {
    expect(widenedNote({ ...everyone, widened: [] })).toBeNull();
  });

  test('names what was left out', () => {
    expect(widenedNote({ ...everyone, widened: ['age', 'incomeLevels'] })).toBe(
      'Too few shopper profiles matched, so we left out the age range and income levels you chose.',
    );
  });
});
