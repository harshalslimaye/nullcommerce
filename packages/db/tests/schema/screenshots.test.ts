import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import type { Db } from '../../src';
import { messages } from '../../src/schema/messages';
import { personas } from '../../src/schema/personas';
import { scans } from '../../src/schema/scans';
import { screenshots } from '../../src/schema/screenshots';
import { resetTestDb, setupTestDb, violatedConstraint } from '../helpers/test-db';

let db: Db;
let messageId: string;

beforeAll(async () => {
  db = await setupTestDb();
});

beforeEach(async () => {
  await resetTestDb(db);

  const [scan] = await db
    .insert(scans)
    .values({ canonicalUrl: 'https://store.example' })
    .returning();
  const [persona] = await db
    .insert(personas)
    .values({ scanId: scan?.id ?? '' })
    .returning();
  const [message] = await db
    .insert(messages)
    .values({
      scanId: scan?.id ?? '',
      personaId: persona?.id ?? '',
      role: 'persona',
      type: 'ux_issue',
      text: 'There is no price filter on my phone.',
      url: 'https://store.example/search?q=coin',
      data: { fixable: true },
    })
    .returning();
  messageId = message?.id ?? '';
});

afterAll(() => db.$client.end());

const shot = (filename: string) => ({ messageId, filename, caption: 'Search results' });

describe('screenshots', () => {
  test('saves a screenshot and returns it unchanged, with a generated id', async () => {
    const [saved] = await db.insert(screenshots).values(shot('a.jpg')).returning();

    expect(saved).toMatchObject(shot('a.jpg'));
    expect(saved?.id).toBeTypeOf('string');
  });

  test('allows several screenshots for one message', async () => {
    await db.insert(screenshots).values([shot('a.jpg'), shot('b.jpg')]);

    expect(await db.select().from(screenshots)).toHaveLength(2);
  });

  test('allows no caption', async () => {
    const [saved] = await db
      .insert(screenshots)
      .values({ messageId, filename: 'a.jpg' })
      .returning();

    expect(saved?.caption).toBeNull();
  });

  test('rejects a filename used twice', async () => {
    await db.insert(screenshots).values(shot('a.jpg'));

    expect(await violatedConstraint(db.insert(screenshots).values(shot('a.jpg')))).toBe(
      'screenshots_filename_key',
    );
  });

  test.each([
    ['an empty filename', { filename: ' ' }, 'screenshots_filename_check'],
    ['an empty caption', { caption: ' ' }, 'screenshots_caption_check'],
  ])('rejects %s', async (_, overrides, constraint) => {
    const values = { filename: 'a.jpg', caption: null, ...overrides };
    const insert = db.execute(sql`
      insert into screenshots (message_id, filename, caption)
      values (${messageId}, ${values.filename}, ${values.caption})
    `);

    expect(await violatedConstraint(insert)).toBe(constraint);
  });

  test('deletes a message’s screenshots with the message', async () => {
    await db.insert(screenshots).values(shot('a.jpg'));

    await db.delete(messages).where(eq(messages.id, messageId));

    expect(await db.select().from(screenshots)).toEqual([]);
  });
});
