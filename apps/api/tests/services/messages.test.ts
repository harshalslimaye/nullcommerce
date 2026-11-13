import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Db, schema } from '@nullcommerce/db';
import { resetTestDb, setupTestDb } from '@nullcommerce/db/test-db';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { createMessages } from '../../src/services/messages';

const page = 'https://store.example/products/silver-coin';

let db: Db;
let dir: string;
let scanId: string;
let personaId: string;

beforeAll(async () => {
  db = await setupTestDb();
  dir = await mkdtemp(join(tmpdir(), 'nc-screenshots-'));
});

beforeEach(async () => {
  await resetTestDb(db);
  const [scan] = await db
    .insert(schema.scans)
    .values({ canonicalUrl: 'https://store.example' })
    .returning();
  scanId = scan?.id ?? '';
  const [persona] = await db.insert(schema.personas).values({ scanId }).returning();
  personaId = persona?.id ?? '';
});

afterAll(async () => {
  await db.$client.end();
  await rm(dir, { recursive: true, force: true });
});

const thought = (text: string) => ({
  scanId,
  personaId,
  role: 'persona' as const,
  type: 'info' as const,
  text,
});

const addShot = async (messageId: string, filename: string, caption: string | null = null) => {
  const [shot] = await db
    .insert(schema.screenshots)
    .values({ messageId, filename, caption })
    .returning();
  return shot?.id ?? '';
};

describe('createMessages().listForPersona', () => {
  test('lists a shopper’s messages in order, each with its screenshots', async () => {
    const service = createMessages(db);
    for (const text of ['First', 'Second']) await db.insert(schema.messages).values(thought(text));
    const [issue] = await db
      .insert(schema.messages)
      .values({
        scanId,
        personaId,
        role: 'persona',
        type: 'content_issue',
        text: 'It says 10 kg for ₹1,000.',
        url: page,
        data: { fixable: true },
      })
      .returning();
    const shotId = await addShot(issue?.id ?? '', 'a.jpg', 'Product page');

    const list = await service.listForPersona(personaId);

    expect(list?.map((message) => message.text)).toEqual([
      'First',
      'Second',
      'It says 10 kg for ₹1,000.',
    ]);
    expect(list?.[2]).toMatchObject({
      type: 'content_issue',
      url: page,
      data: { fixable: true },
      screenshots: [{ id: shotId, caption: 'Product page' }],
    });
    expect(list?.[0]?.screenshots).toEqual([]);
  });

  test('lists only messages after the given one', async () => {
    const service = createMessages(db);
    const [first] = await db.insert(schema.messages).values(thought('First')).returning();
    await db.insert(schema.messages).values(thought('Second'));

    const list = await service.listForPersona(personaId, first?.id);

    expect(list?.map((message) => message.text)).toEqual(['Second']);
  });

  test('lists nothing for a shopper with no messages', async () => {
    expect(await createMessages(db).listForPersona(personaId)).toEqual([]);
  });

  test('leaves out other shoppers’ messages', async () => {
    const [other] = await db.insert(schema.personas).values({ scanId }).returning();
    await db.insert(schema.messages).values({ ...thought('Theirs'), personaId: other?.id ?? '' });

    expect(await createMessages(db).listForPersona(personaId)).toEqual([]);
  });

  test('returns null for a persona that does not exist', async () => {
    expect(
      await createMessages(db).listForPersona('99999999-9999-4999-8999-999999999999'),
    ).toBeNull();
  });
});

describe('createMessages().screenshotFile', () => {
  let messageId: string;

  beforeEach(async () => {
    const [message] = await db.insert(schema.messages).values(thought('Look')).returning();
    messageId = message?.id ?? '';
  });

  test('finds a saved image and its type', async () => {
    await writeFile(join(dir, 'b.png'), 'png');
    const id = await addShot(messageId, 'b.png');

    const file = await createMessages(db, { screenshotsDir: dir }).screenshotFile(id);

    expect(file?.contentType).toBe('image/png');
    expect(file?.path.endsWith('b.png')).toBe(true);
  });

  test('finds nothing without screenshot storage', async () => {
    await writeFile(join(dir, 'c.jpg'), 'jpg');
    const id = await addShot(messageId, 'c.jpg');

    expect(await createMessages(db).screenshotFile(id)).toBeNull();
  });

  test('finds nothing when the file is missing or not an image', async () => {
    await writeFile(join(dir, 'notes.txt'), 'text');
    const missing = await addShot(messageId, 'missing.jpg');
    const text = await addShot(messageId, 'notes.txt');
    const service = createMessages(db, { screenshotsDir: dir });

    expect(await service.screenshotFile(missing)).toBeNull();
    expect(await service.screenshotFile(text)).toBeNull();
  });

  test('never serves a file outside screenshot storage', async () => {
    const outside = await mkdtemp(join(tmpdir(), 'nc-outside-'));
    await writeFile(join(outside, 'secret.png'), 'secret');
    await mkdir(join(dir, 'links'), { recursive: true });
    await symlink(join(outside, 'secret.png'), join(dir, 'links', 'secret.png'));
    const service = createMessages(db, { screenshotsDir: dir });

    const climbing = await addShot(messageId, `../${outside.split('/').pop()}/secret.png`);
    const linked = await addShot(messageId, 'links/secret.png');

    expect(await service.screenshotFile(climbing)).toBeNull();
    expect(await service.screenshotFile(linked)).toBeNull();
    await rm(outside, { recursive: true, force: true });
  });
});
