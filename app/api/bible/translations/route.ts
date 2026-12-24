import { connection, NextResponse } from "next/server";
import { BibleApiError, getRemoteBibleTranslations } from "@/lib/api-bible";
import { getDatabase } from "@/lib/database";
import { getNeonStorage, neonRows } from "@/lib/neon-storage";

export async function GET() {
  await connection();
  const localTranslations = getDatabase().prepare(`
    SELECT t.id, t.name, t.language, t.abbreviation, t.copyright_notice, t.license_information,
      (SELECT COUNT(*) FROM bible_verse_texts vt WHERE vt.translation_id = t.id) AS verse_count
    FROM bible_translations t
    ORDER BY t.name
  `).all() as Array<{
    id: number;
    name: string;
    language: string;
    abbreviation: string;
    copyright_notice: string | null;
    license_information: string | null;
    verse_count: number;
  }>;
  const sql = await getNeonStorage();
  const cloudTranslations = sql
    ? neonRows<{
      abbreviation: string;
      name: string;
      language: string;
      copyright_notice: string | null;
      license_information: string;
      verse_count: number;
    }>(await sql`
      SELECT t.abbreviation, t.name, t.language, t.copyright_notice, t.license_information,
        COUNT(v.verse_number)::INTEGER AS verse_count
      FROM sermonbridge_bible_translations t
      LEFT JOIN sermonbridge_bible_verses v ON v.abbreviation = t.abbreviation
      GROUP BY t.abbreviation, t.name, t.language, t.copyright_notice, t.license_information
      ORDER BY t.name
    `)
    : [];
  const translationsByAbbreviation = new Map<string, {
    id: number | string;
    name: string;
    language: string;
    abbreviation: string;
    copyright_notice: string | null;
    license_information: string | null;
    verse_count: number;
    value: string;
    source: string;
  }>();
  for (const translation of localTranslations) {
    translationsByAbbreviation.set(translation.abbreviation, {
      ...translation,
      value: translation.abbreviation,
      source: "local",
    });
  }
  for (const translation of cloudTranslations) {
    translationsByAbbreviation.set(translation.abbreviation, {
      ...translation,
      id: translation.abbreviation,
      value: translation.abbreviation,
      source: "neon",
    });
  }
  try {
    const remoteTranslations = await getRemoteBibleTranslations();
    return NextResponse.json({
      translations: [
        ...translationsByAbbreviation.values(),
        ...remoteTranslations.map((translation) => ({
          ...translation,
          source: "api.bible",
        })),
      ],
    });
  } catch (error) {
    if (error instanceof BibleApiError) {
      return NextResponse.json({ error: "Additional Bible texts are temporarily unavailable." }, { status: 502 });
    }
    throw error;
  }
}
