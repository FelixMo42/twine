import { neon } from '@neondatabase/serverless';

export async function listPoems(env) {
  if (env.DATA_SOURCE === 'demo') {
    return [{
      id: 'welcome',
      title: 'A beginning',
      author: 'Poetry Quest',
      body: 'An empty page, an open door.\nA word becomes a little more.',
    }];
  }

  if (!env.DATABASE_READ_URL) throw new Error('DATABASE_READ_URL is required');
  const sql = neon(env.DATABASE_READ_URL);
  return sql`SELECT id, title, author, body FROM app.poems ORDER BY updated_at DESC, id LIMIT 50`;
}
