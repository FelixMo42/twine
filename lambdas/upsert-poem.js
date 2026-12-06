import { neon } from '@neondatabase/serverless';

export async function savePoem(poem) {
  if (!process.env.DATABASE_WRITE_URL) throw new Error('DATABASE_WRITE_URL is required');
  const sql = neon(process.env.DATABASE_WRITE_URL);
  const [saved] = await sql`
    INSERT INTO app.poems (id, title, author, body)
    VALUES (${poem.id}, ${poem.title}, ${poem.author}, ${poem.body})
    ON CONFLICT (id) DO UPDATE SET
      title = EXCLUDED.title, author = EXCLUDED.author,
      body = EXCLUDED.body, updated_at = now()
    RETURNING id, title, author, body
  `;
  return saved;
}

// Direct Lambda invocation only. AWS IAM authorizes the caller's InvokeFunction.
// Input: { "id": "welcome", "title": "...", "author": "...", "body": "..." }
export function createHandler(writePoem = savePoem) {
  return async (event) => {
    if (!event || typeof event !== 'object' || Array.isArray(event)) {
      throw new Error('Expected a poem object');
    }
    const limits = { id: 100, title: 200, author: 200, body: 20000 };
    const poem = {};
    for (const [field, max] of Object.entries(limits)) {
      const value = event[field];
      if (typeof value !== 'string' || !value.trim() || [...value].length > max) {
        throw new Error(`Invalid ${field}: expected a non-empty string of at most ${max} characters`);
      }
      poem[field] = value;
    }
    try {
      return await writePoem(poem);
    } catch {
      throw new Error('Unable to save poem');
    }
  };
}

export const handler = createHandler();
