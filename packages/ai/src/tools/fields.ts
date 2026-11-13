// Input fields several of the shopper's tools share.
import { z } from 'zod';

export const thoughtField = z
  .string()
  .max(500)
  .optional()
  .describe('What you are thinking right now, in one or two short first-person sentences');

export const refField = z.number().int().describe('The number of the element on the current page');

export const productField = z
  .object({
    name: z.string().describe('The product name as the page shows it'),
    url: z.string().describe('The address of its product page, which you must have opened'),
    price: z.number().positive().optional().describe('Its price as shown, as a plain number'),
  })
  .optional();
