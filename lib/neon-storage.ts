import { neon } from "@neondatabase/serverless";
import type Database from "better-sqlite3";
import { getDatabase } from "./database";

export type NeonClient = ReturnType<typeof neon>;
type QueueItem = { id: number; entity_type: string; entity_id: string; operation: string };
type LocalSession = {
  public_id: string;
  title: string | null;
  preacher_name: string | null;
  started_at: string;
  ended_at: string | null;
  source_language: string | null;
  status: string;
  processing_mode: string;
};
export type CloudMedia = {
  id: string;
  filename: string;
  object_key: string;
  content_type: string;
  kind: "image" | "video";
  byte_size: number;
  created_at: string;
};
type CloudMediaListItem = Omit<CloudMedia, "object_key">;

let client: NeonClient | null = null;
let schemaPromise: Promise<void> | null = null;
let lastUnavailableAt = 0;
const isVercel = Boolean(process.env.VERCEL);

export function neonRows<T extends object>(result: unknown): T[] {
  const rows = Array.isArray(result)
    ? result
    : typeof result === "object" && result !== null && "rows" in result && Array.isArray(result.rows)
      ? result.rows
      : [];
  return rows.filter((row): row is T => typeof row === "object" && row !== null && !Array.isArray(row));
}

export async function getNeonStorage(): Promise<NeonClient | null> {
  const connectionString = process.env.NEON_DATABASE_URL;
  if (!connectionString) {
    if (isVercel) throw new Error("NEON_DATABASE_URL is required for persistent Vercel storage.");
    return null;
  }
  if (Date.now() - lastUnavailableAt < 3000) {
    if (isVercel) throw new Error("Neon is temporarily unavailable.");
    return null;
  }
  client ??= neon(connectionString);

  let timer: ReturnType<typeof setTimeout> | undefined;
  let connectionError: unknown;
  const available = await Promise.race([
    client`SELECT 1`.then(() => true).catch((error: unknown) => {
      connectionError = error;
      return false;
    }),
    new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), 2500);
    }),
  ]);
  if (timer) clearTimeout(timer);
  if (!available) {
    lastUnavailableAt = Date.now();
    if (isVercel) {
      console.error("Could not connect to Neon for persistent Vercel storage.", connectionError);
      throw new Error("Neon is configured but could not be reached.");
    }
    return null;
  }
  lastUnavailableAt = 0;

  if (!schemaPromise) {
    schemaPromise = initializeCloudSchema(client).catch((error: unknown) => {
      schemaPromise = null;
      throw error;
    });
  }
  await schemaPromise;
  if (!isVercel) await flushPendingChanges(getDatabase(), client);
  return client;
}

export async function getNeonClient(): Promise<NeonClient> {
  const connectionString = process.env.NEON_DATABASE_URL;
  if (!connectionString) throw new Error("NEON_DATABASE_URL is required for persistent storage.");
  client ??= neon(connectionString);
  if (!schemaPromise) {
    schemaPromise = initializeCloudSchema(client).catch((error: unknown) => {
      schemaPromise = null;
      throw error;
    });
  }
  await schemaPromise;
  return client;
}

async function initializeCloudSchema(sql: NeonClient) {
  await sql`CREATE TABLE IF NOT EXISTS sermonbridge_sessions (
    public_id UUID PRIMARY KEY,
    title TEXT,
    preacher_name TEXT,
    started_at TEXT NOT NULL,
    ended_at TEXT,
    source_language TEXT,
    status TEXT NOT NULL,
    processing_mode TEXT NOT NULL
  )`;
  await sql`CREATE TABLE IF NOT EXISTS sermonbridge_segments (
    session_id UUID NOT NULL REFERENCES sermonbridge_sessions(public_id) ON DELETE CASCADE,
    sequence_number INTEGER NOT NULL,
    original_language TEXT,
    original_text TEXT NOT NULL,
    translated_text TEXT,
    translation_language TEXT,
    timestamp TEXT NOT NULL,
    PRIMARY KEY (session_id, sequence_number)
  )`;
  await sql`CREATE TABLE IF NOT EXISTS sermonbridge_scriptures (
    public_id UUID PRIMARY KEY,
    session_id UUID NOT NULL REFERENCES sermonbridge_sessions(public_id) ON DELETE CASCADE,
    book_number INTEGER NOT NULL,
    english_name TEXT NOT NULL DEFAULT '',
    french_name TEXT NOT NULL DEFAULT '',
    chapter_number INTEGER NOT NULL,
    start_verse INTEGER,
    end_verse INTEGER,
    confidence_score DOUBLE PRECISION NOT NULL,
    detection_method TEXT NOT NULL,
    projected_at TEXT
  )`;
  await sql`ALTER TABLE sermonbridge_scriptures ADD COLUMN IF NOT EXISTS english_name TEXT NOT NULL DEFAULT ''`;
  await sql`ALTER TABLE sermonbridge_scriptures ADD COLUMN IF NOT EXISTS french_name TEXT NOT NULL DEFAULT ''`;
  await sql`CREATE TABLE IF NOT EXISTS sermonbridge_media (
    id UUID PRIMARY KEY,
    filename TEXT NOT NULL,
    object_key TEXT NOT NULL UNIQUE,
    content_type TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('image', 'video')),
    byte_size BIGINT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`;
  await sql`CREATE TABLE IF NOT EXISTS sermonbridge_bible_translations (
    abbreviation TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    language TEXT NOT NULL CHECK (language IN ('en', 'fr')),
    copyright_notice TEXT,
    license_information TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`;
  await sql`CREATE TABLE IF NOT EXISTS sermonbridge_bible_verses (
    abbreviation TEXT NOT NULL REFERENCES sermonbridge_bible_translations(abbreviation) ON DELETE CASCADE,
    book_number INTEGER NOT NULL,
    chapter_number INTEGER NOT NULL,
    verse_number INTEGER NOT NULL,
    content TEXT NOT NULL,
    PRIMARY KEY (abbreviation, book_number, chapter_number, verse_number)
  )`;
  await sql`CREATE TABLE IF NOT EXISTS sermonbridge_remote_sessions (
    session_id UUID PRIMARY KEY,
    pc_secret_hash TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    expires_at BIGINT NOT NULL,
    closed BOOLEAN NOT NULL DEFAULT FALSE,
    state JSONB NOT NULL DEFAULT '{}'::jsonb
  )`;
  await sql`CREATE INDEX IF NOT EXISTS sermonbridge_remote_sessions_expiry_idx
    ON sermonbridge_remote_sessions (expires_at)`;
  await sql`CREATE TABLE IF NOT EXISTS sermonbridge_remote_pairing_tokens (
    token_hash TEXT PRIMARY KEY,
    session_id UUID NOT NULL REFERENCES sermonbridge_remote_sessions(session_id) ON DELETE CASCADE,
    expires_at BIGINT NOT NULL
  )`;
  await sql`CREATE INDEX IF NOT EXISTS sermonbridge_remote_pairing_tokens_expiry_idx
    ON sermonbridge_remote_pairing_tokens (expires_at)`;
  await sql`CREATE TABLE IF NOT EXISTS sermonbridge_remote_devices (
    session_id UUID NOT NULL REFERENCES sermonbridge_remote_sessions(session_id) ON DELETE CASCADE,
    device_id UUID NOT NULL,
    key_hash TEXT NOT NULL,
    name TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('awaiting_approval', 'connected', 'disconnected')),
    connected_at BIGINT,
    created_at BIGINT NOT NULL,
    PRIMARY KEY (session_id, device_id)
  )`;
  await sql`CREATE TABLE IF NOT EXISTS sermonbridge_remote_rate_limits (
    scope TEXT NOT NULL,
    subject_hash TEXT NOT NULL,
    window_start BIGINT NOT NULL,
    request_count INTEGER NOT NULL,
    expires_at BIGINT NOT NULL,
    PRIMARY KEY (scope, subject_hash, window_start)
  )`;
  await sql`CREATE INDEX IF NOT EXISTS sermonbridge_remote_rate_limits_expiry_idx
    ON sermonbridge_remote_rate_limits (expires_at)`;
}

export async function listCloudMedia(sql: NeonClient) {
  return neonRows<CloudMediaListItem>(await sql`
    SELECT id, filename, content_type, kind, byte_size::INTEGER AS byte_size, created_at
    FROM sermonbridge_media
    WHERE kind IN ('image', 'video')
    ORDER BY created_at DESC, id DESC
  `);
}

export async function getCloudMedia(sql: NeonClient, id: string) {
  const [media] = neonRows<CloudMedia>(await sql`
    SELECT id, filename, object_key, content_type, kind, byte_size::INTEGER AS byte_size, created_at
    FROM sermonbridge_media
    WHERE id = ${id} AND kind IN ('image', 'video')
  `);
  return media;
}

export async function insertCloudMedia(sql: NeonClient, media: Omit<CloudMedia, "created_at">) {
  await sql`INSERT INTO sermonbridge_media
    (id, filename, object_key, content_type, kind, byte_size)
    VALUES (${media.id}, ${media.filename}, ${media.object_key}, ${media.content_type},
      ${media.kind}, ${media.byte_size})
    ON CONFLICT (id) DO UPDATE SET
      filename = EXCLUDED.filename,
      object_key = EXCLUDED.object_key,
      content_type = EXCLUDED.content_type,
      kind = EXCLUDED.kind,
      byte_size = EXCLUDED.byte_size`;
}

export async function deleteCloudMedia(sql: NeonClient, id: string) {
  await sql`DELETE FROM sermonbridge_media WHERE id = ${id}`;
}

export function queueOfflineChange(
  db: Database.Database,
  entityType: "session" | "segment" | "scripture",
  entityId: string,
) {
  db.prepare(`
    INSERT INTO sync_queue (entity_type, entity_id, operation)
    SELECT ?, ?, 'upsert'
    WHERE NOT EXISTS (
      SELECT 1 FROM sync_queue
      WHERE entity_type = ? AND entity_id = ? AND sync_status = 'pending'
    )
  `).run(entityType, entityId, entityType, entityId);
}

export async function flushPendingChanges(db: Database.Database, sql: NeonClient) {
  const pending = db.prepare(`
    SELECT id, entity_type, entity_id, operation
    FROM sync_queue
    WHERE sync_status = 'pending'
    ORDER BY id
  `).all() as QueueItem[];
  const remove = db.prepare("DELETE FROM sync_queue WHERE id = ?");

  for (const item of pending) {
    if (item.operation !== "upsert") {
      throw new Error(`Unsupported offline sync operation: ${item.operation}`);
    }

    if (item.entity_type === "session") {
      const session = db.prepare("SELECT * FROM sermon_sessions WHERE public_id = ?").get(item.entity_id) as LocalSession | undefined;
      if (session) await upsertSession(sql, session);
    } else if (item.entity_type === "segment") {
      const separator = item.entity_id.lastIndexOf(":");
      const sessionId = item.entity_id.slice(0, separator);
      const sequenceNumber = Number(item.entity_id.slice(separator + 1));
      const segment = db.prepare(`
        SELECT s.public_id AS session_id, ts.sequence_number, ts.original_language,
          ts.original_text, ts.translated_text, ts.translation_language, ts.timestamp
        FROM transcription_segments ts
        JOIN sermon_sessions s ON s.id = ts.session_id
        WHERE s.public_id = ? AND ts.sequence_number = ?
      `).get(sessionId, sequenceNumber) as {
        session_id: string;
        sequence_number: number;
        original_language: string | null;
        original_text: string;
        translated_text: string | null;
        translation_language: string | null;
        timestamp: string;
      } | undefined;
      if (segment) await upsertSegment(sql, segment);
    } else if (item.entity_type === "scripture") {
      const scripture = db.prepare(`
        SELECT d.public_id, s.public_id AS session_id, b.book_number, b.english_name, b.french_name, d.chapter_number,
          d.start_verse, d.end_verse, d.confidence_score, d.detection_method, d.projected_at
        FROM detected_scriptures d
        JOIN sermon_sessions s ON s.id = d.session_id
        JOIN bible_books b ON b.id = d.book_id
        WHERE d.public_id = ?
      `).get(item.entity_id) as {
        public_id: string;
        session_id: string;
        book_number: number;
        english_name: string;
        french_name: string;
        chapter_number: number;
        start_verse: number | null;
        end_verse: number | null;
        confidence_score: number;
        detection_method: string;
        projected_at: string | null;
      } | undefined;
      if (scripture) await upsertScripture(sql, scripture);
    } else {
      throw new Error(`Unsupported offline sync entity: ${item.entity_type}`);
    }
    remove.run(item.id);
  }
}

export async function upsertSession(sql: NeonClient, session: LocalSession) {
  await sql`INSERT INTO sermonbridge_sessions
    (public_id, title, preacher_name, started_at, ended_at, source_language, status, processing_mode)
    VALUES (${session.public_id}, ${session.title}, ${session.preacher_name}, ${session.started_at},
      ${session.ended_at}, ${session.source_language}, ${session.status}, ${session.processing_mode})
    ON CONFLICT (public_id) DO UPDATE SET
      title = EXCLUDED.title,
      preacher_name = EXCLUDED.preacher_name,
      started_at = EXCLUDED.started_at,
      ended_at = EXCLUDED.ended_at,
      source_language = EXCLUDED.source_language,
      status = EXCLUDED.status,
      processing_mode = EXCLUDED.processing_mode`;
}

export async function upsertSegment(sql: NeonClient, segment: {
  session_id: string;
  sequence_number: number;
  original_language: string | null;
  original_text: string;
  translated_text: string | null;
  translation_language: string | null;
  timestamp: string;
}) {
  await sql`INSERT INTO sermonbridge_segments
    (session_id, sequence_number, original_language, original_text, translated_text, translation_language, timestamp)
    VALUES (${segment.session_id}, ${segment.sequence_number}, ${segment.original_language},
      ${segment.original_text}, ${segment.translated_text}, ${segment.translation_language}, ${segment.timestamp})
    ON CONFLICT (session_id, sequence_number) DO UPDATE SET
      original_language = EXCLUDED.original_language,
      original_text = EXCLUDED.original_text,
      translated_text = EXCLUDED.translated_text,
      translation_language = EXCLUDED.translation_language,
      timestamp = EXCLUDED.timestamp`;
}

export async function upsertScripture(sql: NeonClient, scripture: {
  public_id: string;
  session_id: string;
  book_number: number;
  english_name: string;
  french_name: string;
  chapter_number: number;
  start_verse: number | null;
  end_verse: number | null;
  confidence_score: number;
  detection_method: string;
  projected_at: string | null;
}) {
  await sql`INSERT INTO sermonbridge_scriptures
    (public_id, session_id, book_number, english_name, french_name, chapter_number, start_verse, end_verse, confidence_score, detection_method, projected_at)
    VALUES (${scripture.public_id}, ${scripture.session_id}, ${scripture.book_number}, ${scripture.english_name}, ${scripture.french_name}, ${scripture.chapter_number},
      ${scripture.start_verse}, ${scripture.end_verse}, ${scripture.confidence_score}, ${scripture.detection_method}, ${scripture.projected_at})
    ON CONFLICT (public_id) DO UPDATE SET
      session_id = EXCLUDED.session_id,
      book_number = EXCLUDED.book_number,
      english_name = EXCLUDED.english_name,
      french_name = EXCLUDED.french_name,
      chapter_number = EXCLUDED.chapter_number,
      start_verse = EXCLUDED.start_verse,
      end_verse = EXCLUDED.end_verse,
      confidence_score = EXCLUDED.confidence_score,
      detection_method = EXCLUDED.detection_method,
      projected_at = EXCLUDED.projected_at`;
}

export function mirrorSessionToSqlite(db: Database.Database, session: LocalSession) {
  db.prepare(`
    INSERT INTO sermon_sessions
      (public_id, title, preacher_name, started_at, ended_at, source_language, status, processing_mode)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(public_id) DO UPDATE SET
      title = excluded.title,
      preacher_name = excluded.preacher_name,
      started_at = excluded.started_at,
      ended_at = excluded.ended_at,
      source_language = excluded.source_language,
      status = excluded.status,
      processing_mode = excluded.processing_mode
  `).run(
    session.public_id,
    session.title,
    session.preacher_name,
    session.started_at,
    session.ended_at,
    session.source_language,
    session.status,
    session.processing_mode,
  );
}

export function mirrorSegmentToSqlite(db: Database.Database, segment: {
  session_id: string;
  sequence_number: number;
  original_language: string | null;
  original_text: string;
  translated_text: string | null;
  translation_language: string | null;
  timestamp: string;
}) {
  const session = db.prepare("SELECT id FROM sermon_sessions WHERE public_id = ?").get(segment.session_id) as { id: number } | undefined;
  if (!session) throw new Error(`Cannot mirror transcript segment: session ${segment.session_id} is missing locally.`);
  db.prepare(`
    INSERT INTO transcription_segments
      (session_id, sequence_number, original_language, original_text, translated_text, translation_language, timestamp)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(session_id, sequence_number) DO UPDATE SET
      original_language = excluded.original_language,
      original_text = excluded.original_text,
      translated_text = excluded.translated_text,
      translation_language = excluded.translation_language,
      timestamp = excluded.timestamp
  `).run(
    session.id,
    segment.sequence_number,
    segment.original_language,
    segment.original_text,
    segment.translated_text,
    segment.translation_language,
    segment.timestamp,
  );
}

export function mirrorScriptureToSqlite(db: Database.Database, scripture: {
  public_id: string;
  session_id: string;
  book_number: number;
  chapter_number: number;
  start_verse: number | null;
  end_verse: number | null;
  confidence_score: number;
  detection_method: string;
  projected_at: string | null;
}) {
  const session = db.prepare("SELECT id FROM sermon_sessions WHERE public_id = ?").get(scripture.session_id) as { id: number } | undefined;
  if (!session) throw new Error(`Cannot mirror detected scripture: session ${scripture.session_id} is missing locally.`);
  const book = db.prepare("SELECT id FROM bible_books WHERE book_number = ?").get(scripture.book_number) as { id: number } | undefined;
  if (!book) throw new Error(`Cannot mirror detected scripture: Bible book ${scripture.book_number} is missing locally.`);
  db.prepare(`
    INSERT INTO detected_scriptures
      (public_id, session_id, book_id, chapter_number, start_verse, end_verse, confidence_score, detection_method, projected_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(public_id) DO UPDATE SET
      session_id = excluded.session_id,
      book_id = excluded.book_id,
      chapter_number = excluded.chapter_number,
      start_verse = excluded.start_verse,
      end_verse = excluded.end_verse,
      confidence_score = excluded.confidence_score,
      detection_method = excluded.detection_method,
      projected_at = excluded.projected_at
  `).run(
    scripture.public_id,
    session.id,
    book.id,
    scripture.chapter_number,
    scripture.start_verse,
    scripture.end_verse,
    scripture.confidence_score,
    scripture.detection_method,
    scripture.projected_at,
  );
}
