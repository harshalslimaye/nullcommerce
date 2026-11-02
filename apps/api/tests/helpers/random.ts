// A small seeded generator (Park–Miller), so a test can repeat the same draws. The seed must be
// from 1 to 2147483646. Its first draws from a small seed are all near 0, so they are skipped.
export const seeded = (seed: number) => {
  let state = seed;
  const next = () => {
    state = (state * 16_807) % 2_147_483_647;
    return (state - 1) / 2_147_483_646;
  };
  for (let i = 0; i < 10; i += 1) next();
  return next;
};
