import { asc, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import type { Db } from '../../src';
import { messages } from '../../src/schema/messages';
import { personas } from '../../src/schema/personas';
import { scans } from '../../src/schema/scans';
import { resetTestDb, setupTestDb, violatedConstraint } from '../helpers/test-db';

const page = 'https://store.example/products/silver-coin';

let db: Db;
let scanId: string;
let personaId: string;

beforeAll(async () => {
  db = await setupTestDb();
});

beforeEach(async () => {
  await resetTestDb(db);

  const [scan] = await db
    .insert(scans)
    .values({ canonicalUrl: 'https://store.example' })
    .returning();
  scanId = scan?.id ?? '';

  const [persona] = await db.insert(personas).values({ scanId }).returning();
  personaId = persona?.id ?? '';
});

afterAll(() => db.$client.end());

const thought = (text: string) => ({
  scanId,
  personaId,
  role: 'persona' as const,
  type: 'info' as const,
  text,
});

// Inserts through raw SQL so a value the TypeScript types forbid can still reach the database.
function insertRaw(overrides: Record<string, unknown>) {
  const values = {
    scanId,
    personaId,
    role: 'persona',
    type: 'info',
    text: 'A thought.',
    url: null,
    data: null,
    ...overrides,
  };

  return db.execute(sql`
    insert into messages (scan_id, persona_id, role, type, text, url, data)
    values (${values.scanId}, ${values.personaId}, ${values.role}, ${values.type}, ${values.text},
      ${values.url}, ${values.data}::jsonb)
  `);
}

describe('messages', () => {
  test('saves a message and returns it unchanged, with a generated id and time', async () => {
    const issue = {
      scanId,
      personaId,
      role: 'persona' as const,
      type: 'content_issue' as const,
      text: 'It says 10 kg for ₹1,000.',
      url: page,
      data: { fixable: true, product: { name: 'Pure Silver Coin', url: page, price: 1000 } },
    };

    const [saved] = await db.insert(messages).values(issue).returning();

    expect(saved).toMatchObject(issue);
    expect(saved?.id).toBeTypeOf('string');
    expect(saved?.createdAt).toBeInstanceOf(Date);
  });

  test('gives version 7 ids, which sort in the order the messages were written', async () => {
    const texts = Array.from({ length: 20 }, (_, index) => `Thought ${index}`);
    for (const text of texts) await db.insert(messages).values(thought(text));

    const saved = await db.select().from(messages).orderBy(asc(messages.id));

    expect(saved.map((message) => message.text)).toEqual(texts);
    for (const message of saved) expect(message.id[14]).toBe('7');
  });

  test.each([
    ['an unknown role', { role: 'user' }, 'messages_role_check'],
    ['an unknown type', { type: 'chat' }, 'messages_type_check'],
    ['empty text', { text: '  ' }, 'messages_text_check'],
    ['data that is not an object', { data: '[]' }, 'messages_data_check'],
    ['an error from the shopper', { type: 'error' }, 'messages_error_from_system'],
    ['a content issue with no page', { type: 'content_issue' }, 'messages_evidence_has_url'],
    ['a UX issue with no page', { type: 'ux_issue' }, 'messages_evidence_has_url'],
    ['a decision with no page', { type: 'decision' }, 'messages_evidence_has_url'],
  ])('rejects %s', async (_, overrides, constraint) => {
    expect(await violatedConstraint(insertRaw(overrides))).toBe(constraint);
  });

  test('accepts a thought or system note with no page', async () => {
    await insertRaw({});
    await insertRaw({ role: 'system', type: 'error', data: '{"reason":"unreachable"}' });

    expect(await db.select().from(messages)).toHaveLength(2);
  });

  test('rejects a persona from another scan', async () => {
    const [other] = await db
      .insert(scans)
      .values({ canonicalUrl: 'https://other.example' })
      .returning();

    const mixed = db.insert(messages).values({ ...thought('Wrong scan'), scanId: other?.id ?? '' });

    expect(await violatedConstraint(mixed)).toBe('messages_persona_scan_fkey');
  });

  test('deletes a shopper’s messages with the shopper', async () => {
    await db.insert(messages).values(thought('Hello'));

    await db.delete(personas).where(eq(personas.id, personaId));

    expect(await db.select().from(messages)).toEqual([]);
  });

  test('deletes a scan’s messages with the scan', async () => {
    await db.insert(messages).values(thought('Hello'));

    await db.delete(scans).where(eq(scans.id, scanId));

    expect(await db.select().from(messages)).toEqual([]);
  });
});
