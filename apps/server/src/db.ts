import pg from "pg";

let pool: pg.Pool | null = null;

/** DATABASE_URL이 없으면 null. 로컬에서 DB 없이 서버만 띄울 때를 위해. */
export function getPool(): pg.Pool | null {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  pool ??= new pg.Pool({ connectionString: url, max: 5 });
  return pool;
}

export async function pingDb(): Promise<boolean> {
  const p = getPool();
  if (!p) return false;
  try {
    await p.query("select 1");
    return true;
  } catch {
    return false;
  }
}

export async function closeDb(): Promise<void> {
  await pool?.end();
  pool = null;
}
