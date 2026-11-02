// Returns a number in [0, 1), like Math.random. Persona helpers take one so the scan's seeded
// Faker can drive every draw in a run, and tests can pass their own.
export type Random = () => number;
