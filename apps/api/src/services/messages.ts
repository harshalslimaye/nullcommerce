// Reads a shopper's story of their visit, and the screenshots that back it up. Nothing here writes:
// the visit runner adds messages as the shopper browses.
import { realpath } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { type Db, schema } from '@nullcommerce/db';
import { and, asc, eq, gt, inArray } from 'drizzle-orm';

const { messages, personas, screenshots } = schema;

const imageTypes: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

export type MessagesServiceOptions = {
  // Where screenshot files are kept. Without it, no screenshot can be served.
  screenshotsDir?: string;
};

export function createMessages(db: Db, { screenshotsDir }: MessagesServiceOptions = {}) {
  return {
    // A shopper's messages in the order they were written, each with its screenshots. With `after`,
    // only those written after that message. Null when no persona has this id.
    async listForPersona(personaId: string, after?: string) {
      const [persona] = await db
        .select({ id: personas.id })
        .from(personas)
        .where(eq(personas.id, personaId));
      if (!persona) return null;

      const rows = await db
        .select({
          id: messages.id,
          role: messages.role,
          type: messages.type,
          text: messages.text,
          url: messages.url,
          data: messages.data,
          createdAt: messages.createdAt,
        })
        .from(messages)
        .where(
          after
            ? and(eq(messages.personaId, personaId), gt(messages.id, after))
            : eq(messages.personaId, personaId),
        )
        .orderBy(asc(messages.id));

      const shots = rows.length
        ? await db
            .select({
              id: screenshots.id,
              messageId: screenshots.messageId,
              caption: screenshots.caption,
            })
            .from(screenshots)
            .where(
              inArray(
                screenshots.messageId,
                rows.map((row) => row.id),
              ),
            )
            .orderBy(asc(screenshots.createdAt), asc(screenshots.id))
        : [];

      return rows.map((row) => ({
        ...row,
        screenshots: shots
          .filter((shot) => shot.messageId === row.id)
          .map(({ id, caption }) => ({ id, caption })),
      }));
    },

    // Where a screenshot's file is and what type it is. Null when there is no such screenshot, no
    // screenshot storage, or a file name that would lead outside it.
    async screenshotFile(id: string) {
      if (!screenshotsDir) return null;
      const [shot] = await db
        .select({ filename: screenshots.filename })
        .from(screenshots)
        .where(eq(screenshots.id, id));
      if (!shot) return null;

      const contentType = imageTypes[extname(shot.filename).toLowerCase()];
      if (!contentType) return null;

      const root = resolve(screenshotsDir);
      const path = await realpath(resolve(root, shot.filename)).catch(() => null);
      const realRoot = await realpath(root).catch(() => null);
      if (!path || !realRoot || !path.startsWith(realRoot + sep)) return null;

      return { path, contentType };
    },
  };
}

export type MessagesService = ReturnType<typeof createMessages>;
