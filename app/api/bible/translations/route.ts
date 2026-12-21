import { connection, NextResponse } from "next/server";
import { BibleApiError, getRemoteBibleTranslations } from "@/lib/api-bible";
import { getDatabase } from "@/lib/database";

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
  try {
    const remoteTranslations = await getRemoteBibleTranslations();
    return NextResponse.json({
      translations: [
        ...localTranslations.map((translation) => ({
          ...translation,
          value: translation.abbreviation,
          source: "local",
        })),
        ...remoteTranslations.map((translation) => ({
          ...translation,
          source: "api.bible",
        })),
      ],
    });
  } catch (error) {
    if (error instanceof BibleApiError) {
      return NextResponse.json({ error: error.message }, { status: 502 });
    }
    throw error;
  }
}
