// Picks what a simulated shopper checks before deciding to buy. The items apply to any product, so
// they are picked at random in code rather than by a model: each item is equally likely, and none
// is picked twice.
import { type MustConfirm, mustConfirmItems } from '@nullcommerce/shared';
import type { Random } from './random';

// `count` different items, in the order they were drawn.
export function pickMustConfirm(count: number, random: Random = Math.random): MustConfirm[] {
  if (!Number.isInteger(count) || count < 0 || count > mustConfirmItems.length) {
    throw new RangeError(
      `Expected a whole number of items from 0 to ${mustConfirmItems.length}, but got ${count}`,
    );
  }

  // The first `count` steps of a Fisher–Yates shuffle: each step moves one random item, from those
  // not yet picked, to the front.
  const items = [...mustConfirmItems];
  for (let i = 0; i < count; i += 1) {
    const j = i + Math.floor(random() * (items.length - i));
    [items[i], items[j]] = [items[j] as MustConfirm, items[i] as MustConfirm];
  }
  return items.slice(0, count);
}
