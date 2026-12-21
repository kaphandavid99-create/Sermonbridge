import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import worldEnglishBible from "@/data/world_english_bible.json";

let database: Database.Database | null = null;

export function getDatabase() {
  if (database) return database;

  const isVercel = Boolean(process.env.VERCEL);
  const databasePath = isVercel
    ? ":memory:"
    : path.join(process.cwd(), ".data", "sermonbridge.sqlite");
  if (!isVercel) fs.mkdirSync(path.dirname(databasePath), { recursive: true });
  database = new Database(databasePath);
  database.pragma("journal_mode = WAL");
  database.pragma("foreign_keys = ON");
  initializeDatabase(database);
  return database;
}

function initializeDatabase(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS bible_translations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      language TEXT NOT NULL,
      abbreviation TEXT NOT NULL UNIQUE,
      copyright_notice TEXT,
      license_information TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS bible_books (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      book_number INTEGER NOT NULL UNIQUE,
      english_name TEXT NOT NULL,
      french_name TEXT NOT NULL,
      testament TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS bible_chapters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      book_id INTEGER NOT NULL REFERENCES bible_books(id) ON DELETE CASCADE,
      chapter_number INTEGER NOT NULL,
      UNIQUE(book_id, chapter_number)
    );
    CREATE TABLE IF NOT EXISTS bible_verses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chapter_id INTEGER NOT NULL REFERENCES bible_chapters(id) ON DELETE CASCADE,
      verse_number INTEGER NOT NULL,
      UNIQUE(chapter_id, verse_number)
    );
    CREATE TABLE IF NOT EXISTS bible_verse_texts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      verse_id INTEGER NOT NULL REFERENCES bible_verses(id) ON DELETE CASCADE,
      translation_id INTEGER NOT NULL REFERENCES bible_translations(id) ON DELETE CASCADE,
      content TEXT NOT NULL,
      UNIQUE(verse_id, translation_id)
    );
    CREATE VIRTUAL TABLE IF NOT EXISTS bible_verse_search USING fts5(
      content,
      translation_id UNINDEXED,
      verse_id UNINDEXED
    );
    CREATE TRIGGER IF NOT EXISTS bible_verse_texts_search_insert
    AFTER INSERT ON bible_verse_texts
    BEGIN
      INSERT INTO bible_verse_search (rowid, content, translation_id, verse_id)
      VALUES (NEW.id, NEW.content, NEW.translation_id, NEW.verse_id);
    END;
    CREATE TRIGGER IF NOT EXISTS bible_verse_texts_search_update
    AFTER UPDATE OF content, translation_id, verse_id ON bible_verse_texts
    BEGIN
      DELETE FROM bible_verse_search WHERE rowid = OLD.id;
      INSERT INTO bible_verse_search (rowid, content, translation_id, verse_id)
      VALUES (NEW.id, NEW.content, NEW.translation_id, NEW.verse_id);
    END;
    CREATE TRIGGER IF NOT EXISTS bible_verse_texts_search_delete
    AFTER DELETE ON bible_verse_texts
    BEGIN
      DELETE FROM bible_verse_search WHERE rowid = OLD.id;
    END;
    CREATE TABLE IF NOT EXISTS bible_aliases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      book_id INTEGER NOT NULL REFERENCES bible_books(id) ON DELETE CASCADE,
      language TEXT NOT NULL,
      alias TEXT NOT NULL,
      UNIQUE(book_id, language, alias)
    );
    CREATE TABLE IF NOT EXISTS sermon_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      church_id INTEGER,
      title TEXT,
      preacher_name TEXT,
      started_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      ended_at TEXT,
      source_language TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      processing_mode TEXT NOT NULL DEFAULT 'offline'
    );
    CREATE TABLE IF NOT EXISTS transcription_segments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id INTEGER NOT NULL REFERENCES sermon_sessions(id) ON DELETE CASCADE,
      sequence_number INTEGER NOT NULL,
      original_language TEXT,
      original_text TEXT NOT NULL,
      translated_text TEXT,
      translation_language TEXT,
      timestamp TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(session_id, sequence_number)
    );
    CREATE TABLE IF NOT EXISTS detected_scriptures (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id INTEGER NOT NULL REFERENCES sermon_sessions(id) ON DELETE CASCADE,
      book_id INTEGER NOT NULL REFERENCES bible_books(id),
      chapter_number INTEGER NOT NULL,
      start_verse INTEGER,
      end_verse INTEGER,
      confidence_score REAL NOT NULL,
      detection_method TEXT NOT NULL,
      projected_at TEXT
    );
    CREATE TABLE IF NOT EXISTS application_settings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      setting_key TEXT NOT NULL UNIQUE,
      setting_value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS platform_media (
      id TEXT PRIMARY KEY,
      filename TEXT NOT NULL,
      object_key TEXT NOT NULL UNIQUE,
      content_type TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('image', 'video', 'logo')),
      byte_size INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS sync_queue (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      operation TEXT NOT NULL,
      sync_status TEXT NOT NULL DEFAULT 'pending',
      retry_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  db.exec(`
    INSERT OR IGNORE INTO bible_verse_search (rowid, content, translation_id, verse_id)
    SELECT vt.id, vt.content, vt.translation_id, vt.verse_id
    FROM bible_verse_texts vt
    WHERE NOT EXISTS (SELECT 1 FROM bible_verse_search search WHERE search.rowid = vt.id)
  `);

  addPublicIdColumn(db, "sermon_sessions");
  addPublicIdColumn(db, "detected_scriptures");
  enqueueExistingSermonData(db);
  seedBible(db);
  seedWorldEnglishBible(db);
}

function addPublicIdColumn(db: Database.Database, table: "sermon_sessions" | "detected_scriptures") {
  const columns = db.pragma(`table_info(${table})`) as Array<{ name: string }>;
  if (!columns.some((column) => column.name === "public_id")) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN public_id TEXT`);
  }

  const missingIds = db.prepare(`SELECT id FROM ${table} WHERE public_id IS NULL OR public_id = ''`).all() as Array<{ id: number }>;
  const updateId = db.prepare(`UPDATE ${table} SET public_id = ? WHERE id = ?`);
  for (const row of missingIds) updateId.run(randomUUID(), row.id);
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_${table}_public_id ON ${table}(public_id)`);
}

function enqueueExistingSermonData(db: Database.Database) {
  const migration = db.prepare("SELECT 1 FROM application_settings WHERE setting_key = 'neon_initial_sync_queued'").get();
  if (migration) return;

  db.exec(`
    INSERT INTO sync_queue (entity_type, entity_id, operation)
    SELECT 'session', public_id, 'upsert'
    FROM sermon_sessions
    WHERE NOT EXISTS (
      SELECT 1 FROM sync_queue
      WHERE entity_type = 'session' AND entity_id = sermon_sessions.public_id
    );
    INSERT INTO sync_queue (entity_type, entity_id, operation)
    SELECT 'segment', s.public_id || ':' || ts.sequence_number, 'upsert'
    FROM transcription_segments ts
    JOIN sermon_sessions s ON s.id = ts.session_id
    WHERE NOT EXISTS (
      SELECT 1 FROM sync_queue
      WHERE entity_type = 'segment' AND entity_id = s.public_id || ':' || ts.sequence_number
    );
    INSERT INTO sync_queue (entity_type, entity_id, operation)
    SELECT 'scripture', ds.public_id, 'upsert'
    FROM detected_scriptures ds
    WHERE NOT EXISTS (
      SELECT 1 FROM sync_queue
      WHERE entity_type = 'scripture' AND entity_id = ds.public_id
    );
  `);
  db.prepare("INSERT INTO application_settings (setting_key, setting_value) VALUES ('neon_initial_sync_queued', 'true')").run();
}

const books: Array<[number, string, string, "Old Testament" | "New Testament"]> = [
  [1,"Genesis","Genèse","Old Testament"],[2,"Exodus","Exode","Old Testament"],[3,"Leviticus","Lévitique","Old Testament"],[4,"Numbers","Nombres","Old Testament"],[5,"Deuteronomy","Deutéronome","Old Testament"],[6,"Joshua","Josué","Old Testament"],[7,"Judges","Juges","Old Testament"],[8,"Ruth","Ruth","Old Testament"],[9,"1 Samuel","1 Samuel","Old Testament"],[10,"2 Samuel","2 Samuel","Old Testament"],[11,"1 Kings","1 Rois","Old Testament"],[12,"2 Kings","2 Rois","Old Testament"],[13,"1 Chronicles","1 Chroniques","Old Testament"],[14,"2 Chronicles","2 Chroniques","Old Testament"],[15,"Ezra","Esdras","Old Testament"],[16,"Nehemiah","Néhémie","Old Testament"],[17,"Esther","Esther","Old Testament"],[18,"Job","Job","Old Testament"],[19,"Psalms","Psaumes","Old Testament"],[20,"Proverbs","Proverbes","Old Testament"],[21,"Ecclesiastes","Ecclésiaste","Old Testament"],[22,"Song of Solomon","Cantique des Cantique","Old Testament"],[23,"Isaiah","Ésaïe","Old Testament"],[24,"Jeremiah","Jérémie","Old Testament"],[25,"Lamentations","Lamentations","Old Testament"],[26,"Ezekiel","Ézéchiel","Old Testament"],[27,"Daniel","Daniel","Old Testament"],[28,"Hosea","Osée","Old Testament"],[29,"Joel","Joël","Old Testament"],[30,"Amos","Amos","Old Testament"],[31,"Obadiah","Abdias","Old Testament"],[32,"Jonah","Jonas","Old Testament"],[33,"Micah","Michée","Old Testament"],[34,"Nahum","Nahum","Old Testament"],[35,"Habakkuk","Habacuc","Old Testament"],[36,"Zephaniah","Sophonie","Old Testament"],[37,"Haggai","Aggée","Old Testament"],[38,"Zechariah","Zacharie","Old Testament"],[39,"Malachi","Malachie","Old Testament"],
  [40,"Matthew","Matthieu","New Testament"],[41,"Mark","Marc","New Testament"],[42,"Luke","Luc","New Testament"],[43,"John","Jean","New Testament"],[44,"Acts","Actes","New Testament"],[45,"Romans","Romains","New Testament"],[46,"1 Corinthians","1 Corinthiens","New Testament"],[47,"2 Corinthians","2 Corinthiens","New Testament"],[48,"Galatians","Galates","New Testament"],[49,"Ephesians","Éphésiens","New Testament"],[50,"Philippians","Philippiens","New Testament"],[51,"Colossians","Colossiens","New Testament"],[52,"1 Thessalonians","1 Thessaloniciens","New Testament"],[53,"2 Thessalonians","2 Thessaloniciens","New Testament"],[54,"1 Timothy","1 Timothée","New Testament"],[55,"2 Timothy","2 Timothée","New Testament"],[56,"Titus","Tite","New Testament"],[57,"Philemon","Philémon","New Testament"],[58,"Hebrews","Hébreux","New Testament"],[59,"James","Jacques","New Testament"],[60,"1 Peter","1 Pierre","New Testament"],[61,"2 Peter","2 Pierre","New Testament"],[62,"1 John","1 Jean","New Testament"],[63,"2 John","2 Jean","New Testament"],[64,"3 John","3 Jean","New Testament"],[65,"Jude","Jude","New Testament"],[66,"Revelation","Apocalypse","New Testament"],
];

function seedBible(db: Database.Database) {
  const count = (db.prepare("SELECT COUNT(*) AS count FROM bible_books").get() as { count: number }).count;
  if (count > 0) return;

  const insertBook = db.prepare("INSERT INTO bible_books (book_number, english_name, french_name, testament) VALUES (?, ?, ?, ?)");
  const insertAlias = db.prepare("INSERT OR IGNORE INTO bible_aliases (book_id, language, alias) VALUES (?, ?, ?)");

  for (const [number, english, french, testament] of books) {
    insertBook.run(number, english, french, testament);
    const book = db.prepare("SELECT id FROM bible_books WHERE book_number = ?").get(number) as { id: number };
    insertAlias.run(book.id, "en", english);
    insertAlias.run(book.id, "fr", french);
  }

}

function seedWorldEnglishBible(db: Database.Database) {
  const translation = worldEnglishBible.translation;
  db.prepare(`
    INSERT INTO bible_translations
      (name, language, abbreviation, copyright_notice, license_information)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(abbreviation) DO UPDATE SET
      name = excluded.name,
      language = excluded.language,
      copyright_notice = excluded.copyright_notice,
      license_information = excluded.license_information
  `).run(
    translation.name,
    translation.language,
    translation.abbreviation,
    translation.copyright_notice,
    translation.license_information,
  );

  const translationRow = db.prepare("SELECT id FROM bible_translations WHERE abbreviation = ?")
    .get(translation.abbreviation) as { id: number } | undefined;
  if (!translationRow) throw new Error("World English Bible translation could not be initialized.");

  const verseCount = db.prepare("SELECT COUNT(*) AS count FROM bible_verse_texts WHERE translation_id = ?")
    .get(translationRow.id) as { count: number };
  if (verseCount.count >= worldEnglishBible.verses.length) return;

  const bookIds = new Map(
    (db.prepare("SELECT id, book_number FROM bible_books").all() as Array<{ id: number; book_number: number }>)
      .map((book) => [book.book_number, book.id]),
  );
  const missingBook = worldEnglishBible.verses.find((verse) => !bookIds.has(verse.book_number));
  if (missingBook) throw new Error(`Bible book number ${missingBook.book_number} is not available locally.`);

  const insertChapter = db.prepare("INSERT OR IGNORE INTO bible_chapters (book_id, chapter_number) VALUES (?, ?)");
  const findChapter = db.prepare("SELECT id FROM bible_chapters WHERE book_id = ? AND chapter_number = ?");
  const insertVerse = db.prepare("INSERT OR IGNORE INTO bible_verses (chapter_id, verse_number) VALUES (?, ?)");
  const saveVerse = db.prepare(`
    INSERT INTO bible_verse_texts (verse_id, translation_id, content)
    SELECT v.id, ?, ?
    FROM bible_verses v
    JOIN bible_chapters c ON c.id = v.chapter_id
    WHERE c.book_id = ? AND c.chapter_number = ? AND v.verse_number = ?
    ON CONFLICT(verse_id, translation_id) DO UPDATE SET content = excluded.content
  `);

  db.transaction(() => {
    const chapterIds = new Map<string, number>();
    for (const verse of worldEnglishBible.verses) {
      const bookId = bookIds.get(verse.book_number);
      if (bookId === undefined) throw new Error(`Bible book number ${verse.book_number} is not available locally.`);

      const chapterKey = `${verse.book_number}:${verse.chapter}`;
      let chapterId = chapterIds.get(chapterKey);
      if (chapterId === undefined) {
        insertChapter.run(bookId, verse.chapter);
        const chapter = findChapter.get(bookId, verse.chapter) as { id: number } | undefined;
        if (!chapter) throw new Error(`Could not initialize ${verse.book_number} ${verse.chapter}.`);
        chapterId = chapter.id;
        chapterIds.set(chapterKey, chapterId);
      }

      insertVerse.run(chapterId, verse.verse);
      saveVerse.run(translationRow.id, verse.content, bookId, verse.chapter, verse.verse);
    }
  })();
}
