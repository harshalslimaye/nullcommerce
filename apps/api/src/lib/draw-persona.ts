// Draws a simulated shopper's facts in code, never by a model. What a model writes for the shopper
// (preferences, constraints and past experiences) comes later, and cannot change these.
import { createHash } from 'node:crypto';
import { base, en, en_IN, Faker, type LocaleDefinition } from '@faker-js/faker';
import type { schema } from '@nullcommerce/db';
import {
  type DeviceType,
  deviceTypes,
  type IncomeLevel,
  neededWithinDays,
  type PersonaFacts,
  type StoreProfile,
} from '@nullcommerce/shared';
import { pickBrowsingBudget } from './browsing-budget';
import { budgetFor } from './budget';
import { pickMustConfirm } from './must-confirm';
import { pickOne, type Random } from './random';

const minMustConfirm = 3;
const maxMustConfirm = 5;

// A Map, because country codes are upper case, which the naming lint rejects as object keys.
const fakerLocales: ReadonlyMap<string, LocaleDefinition> = new Map([['IN', en_IN]]);

type Category = StoreProfile['categories'][number];
type PricedCategory = Category & { priceRange: NonNullable<Category['priceRange']> };

export type DrawFactsInput = {
  template: Pick<
    typeof schema.templates.$inferSelect,
    'age' | 'gender' | 'occupation' | 'maritalStatus' | 'children' | 'incomeLevel'
  >;
  country: string;
  currency: string;
  categories: readonly PricedCategory[];
  locations: readonly { city: string; region: string | null; postalCode: string }[];
  paymentMethods: readonly { code: string }[];
  deviceType: DeviceType;
  // The income levels the scan's shoppers were drawn from. Each category's price range is split into
  // one budget band per level (see `budgetFor`).
  incomeLevels: readonly IncomeLevel[];
};

// The categories a shopper can be sent to: a budget needs a price range above zero.
export const pricedCategories = (categories: readonly Category[]) =>
  categories.filter((category): category is PricedCategory => (category.priceRange?.min ?? 0) > 0);

// One Faker for one shopper, with its own state, seeded from a string such as the persona's id.
// The values are saved with the persona, so nothing depends on a later run giving the same ones.
export function createSeededFaker(country: string, seed: string) {
  const locale = fakerLocales.get(country);
  if (!locale) throw new RangeError(`No Faker locale for country: ${country}`);

  const faker = new Faker({ locale: [locale, en, base] });
  const digest = createHash('sha256').update(seed).digest();
  faker.seed([0, 4, 8, 12].map((offset) => digest.readUInt32BE(offset)));
  return faker;
}

// A Random driven by a seeded Faker, so all of a shopper's draws come from one source.
export const fakerRandom =
  (faker: Faker): Random =>
  () =>
    faker.number.float();

// One device per shopper, split evenly and shuffled. An odd count's extra shopper gets either one.
// `taken` holds the devices a scan's finished shoppers already have, so the scan stays split evenly.
export function drawDeviceTypes(
  count: number,
  random: Random = Math.random,
  taken: readonly DeviceType[] = [],
): DeviceType[] {
  if (!Number.isInteger(count) || count < 0) {
    throw new RangeError(`Expected a whole number of shoppers, but got ${count}`);
  }

  const [first, second] = deviceTypes;
  const firstTaken = taken.filter((device) => device === first).length;
  const secondTaken = taken.length - firstTaken;
  const catchUp = Math.min(count, Math.abs(firstTaken - secondTaken));
  const half = Math.floor((count - catchUp) / 2);
  const devices: DeviceType[] = [
    ...Array.from({ length: catchUp }, () => (firstTaken < secondTaken ? first : second)),
    ...Array.from({ length: half }, () => first),
    ...Array.from({ length: half }, () => second),
  ];
  if ((count - catchUp) % 2 === 1) devices.push(pickOne(deviceTypes, random));

  for (let i = devices.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [devices[i], devices[j]] = [devices[j] as DeviceType, devices[i] as DeviceType];
  }
  return devices;
}

// Each postal code is equally likely, so a city with more codes is more likely. `position` on a
// payment method is never a weight.
export function drawFacts(input: DrawFactsInput, faker: Faker): PersonaFacts {
  const {
    template,
    country,
    currency,
    categories,
    locations,
    paymentMethods,
    deviceType,
    incomeLevels,
  } = input;
  const random = fakerRandom(faker);

  const location = pickOne(locations, random);
  const category = pickOne(categories, random);
  const { max_pages, max_products_opened } = pickBrowsingBudget(random);
  const mustConfirmCount =
    minMustConfirm + Math.floor(random() * (maxMustConfirm - minMustConfirm + 1));

  return {
    version: 2,
    identity: {
      name: `${faker.person.firstName(template.gender)} ${faker.person.lastName(template.gender)}`,
      age: template.age,
      gender: template.gender,
      occupation: template.occupation,
      marital_status: template.maritalStatus,
      children: template.children,
      income_level: template.incomeLevel,
      country,
      city: location.city,
      region: location.region,
      zip: location.postalCode,
    },
    digital_behavior: {
      device_type: deviceType,
      payment_preference: pickOne(paymentMethods, random).code,
      browsing: { max_products_opened, max_pages },
    },
    mission: {
      product_interest: category.name,
      budget: budgetFor(category.priceRange, template.incomeLevel, currency, incomeLevels),
      needed_within_days: pickOne(neededWithinDays, random),
      must_confirm: pickMustConfirm(mustConfirmCount, random),
    },
  };
}
