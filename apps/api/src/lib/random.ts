// Returns a number in [0, 1), like Math.random. Persona helpers take one so the scan's seeded
// Faker can drive every draw in a run, and tests can pass their own.
export type Random = () => number;

// One item, each equally likely.
export function pickOne<T>(items: readonly T[], random: Random = Math.random): T {
  if (items.length === 0) throw new RangeError('Expected at least one item to pick from');
  return items[Math.floor(random() * items.length)] as T;
}
