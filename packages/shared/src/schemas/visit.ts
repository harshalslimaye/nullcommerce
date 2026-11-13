// A shopper's visit to the store. A persona has at most one visit in v1, so its state is kept on the
// persona rather than in a table of its own.

// Queued until a sandbox is free, running while the shopper browses, then finished or failed.
export const visitStatuses = ['queued', 'running', 'finished', 'failed'] as const;

// How a finished visit ended. The shopper decides `would_buy` or `not_buying`; code sets
// `ran_out_of_time` (a browsing limit was reached) and `stopped` (a step or time cap), never the
// model. "Ran out of time" is never the same as deciding not to buy.
export const visitOutcomes = ['would_buy', 'not_buying', 'ran_out_of_time', 'stopped'] as const;

export type VisitStatus = (typeof visitStatuses)[number];
export type VisitOutcome = (typeof visitOutcomes)[number];
