"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { BookOpen, Search, Upload } from "lucide-react";
import { AppShell } from "../components/app-shell";
import { ScrollReveal } from "../components/scroll-reveal";

type BiblePassage = {
  reference: { normalized: string };
  verses: Array<{ verse_number: number; content: string }>;
  translation?: string;
  copyright?: string;
  source?: string;
};

type BibleQuotation = {
  reference: { normalized: string };
  verseNumber: number;
  content: string;
  confidence?: number;
  translation: string;
  copyright?: string;
  source?: string;
};

type CatalogBook = {
  book_number: number;
  english_name: string;
  french_name: string;
  testament: "Old Testament" | "New Testament";
  chapters: Array<{ chapter: number; verseCount: number }>;
};

let projectorChannel: BroadcastChannel | null = null;

function projectScripture(scripture: BiblePassage) {
  if (scripture.source === "api.bible") {
    localStorage.removeItem("sermonbridge-current-scripture");
  } else {
    localStorage.setItem("sermonbridge-current-scripture", JSON.stringify(scripture));
  }
  window.dispatchEvent(new CustomEvent("sermonbridge-scripture", { detail: scripture }));
  projectorChannel ??= new BroadcastChannel("sermonbridge-projector");
  projectorChannel.postMessage({ type: "scripture", payload: scripture });
}

export default function BiblePage() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<BiblePassage[]>([]);
  const [quotations, setQuotations] = useState<BibleQuotation[]>([]);
  const [translations, setTranslations] = useState<Array<{ abbreviation: string; name: string; verse_count: number; value?: string }>>([]);
  const [version, setVersion] = useState("WEB");
  const [loading, setLoading] = useState(false);
  const [importStatus, setImportStatus] = useState("");
  const [importing, setImporting] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [projectionStatus, setProjectionStatus] = useState("");
  const [catalog, setCatalog] = useState<CatalogBook[]>([]);
  const [testament, setTestament] = useState<"Old Testament" | "New Testament">("Old Testament");
  const [selectedBook, setSelectedBook] = useState("");
  const [selectedChapter, setSelectedChapter] = useState("");
  const [selectedVerse, setSelectedVerse] = useState("");
  const [selectedEndVerse, setSelectedEndVerse] = useState("");

  useEffect(() => {
    fetch("/api/bible/translations").then(async (response) => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not load Bible translations.");
      return data;
    }).then((data) => {
      const available = data.translations ?? [];
      setTranslations(available);
      const stored = localStorage.getItem("setting-bible-version");
      if (stored && available.some((translation: { abbreviation: string; value?: string }) => (translation.value ?? translation.abbreviation) === stored)) setVersion(stored);
      else if (available.length) setVersion(available.find((translation: { abbreviation: string }) => translation.abbreviation === "WEB")?.value ?? available[0].value ?? available[0].abbreviation);
    }).catch((error) => setImportStatus(error instanceof Error ? error.message : "Could not load Bible translations."));
  }, []);

  useEffect(() => {
    fetch("/api/bible/catalog", { cache: "no-store" }).then(async (response) => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not load the Bible catalog.");
      return data;
    }).then((data) => setCatalog(data.books ?? []))
      .catch((error) => setSearchError(error instanceof Error ? error.message : "Could not load the Bible catalog."));
  }, []);

  const testamentBooks = catalog.filter((book) => book.testament === testament);
  const activeBook = catalog.find((book) => book.english_name === selectedBook);
  const activeChapter = activeBook?.chapters.find((chapter) => String(chapter.chapter) === selectedChapter);
  const verseCount = activeChapter?.verseCount ?? 0;

  async function search() {
    setLoading(true);
    try {
      const response = await fetch(`/api/bible/search?q=${encodeURIComponent(query)}&version=${encodeURIComponent(version)}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Bible search failed.");
      const matches: BiblePassage[] = data.matches ?? [];
      const quotationMatches: BibleQuotation[] = data.quotations ?? [];
      setResults(matches);
      setQuotations(quotationMatches);
      setSearchError("");
      const passage = matches.find((match) => match.verses.length > 0);
      if (passage) {
        projectScripture(passage);
        setProjectionStatus(`Showing ${passage.reference.normalized} on the projector.`);
      } else {
        const quotation = quotationMatches[0];
        if (quotation) {
          projectScripture({
            ...quotation,
            verses: [{ verse_number: quotation.verseNumber, content: quotation.content }],
          });
          setProjectionStatus(`Showing ${quotation.reference.normalized} on the projector.`);
        } else {
          setProjectionStatus("");
        }

      }
    } catch (error) {
      setSearchError(error instanceof Error ? error.message : "Bible search failed.");
      setResults([]);
      setQuotations([]);
      setProjectionStatus("");
    } finally {
      setLoading(false);
    }
  }

  function projectSelectedReference() {
    if (!selectedBook || !selectedChapter || !selectedVerse) {
      setProjectionStatus("Choose a book, chapter, and verse first.");
      return;
    }
    const chapter = Number(selectedChapter);
    const startVerse = Number(selectedVerse);
    const endVerse = selectedEndVerse ? Number(selectedEndVerse) : startVerse;
    if (endVerse < startVerse) {
      setProjectionStatus("The ending verse must be equal to or after the starting verse.");
      return;
    }
    const reference = `${selectedBook} ${chapter}:${startVerse}${endVerse !== startVerse ? `-${endVerse}` : ""}`;
    setQuery(reference);
    void searchReference(reference);
  }

  async function searchReference(reference: string) {
    setLoading(true);
    try {
      const response = await fetch(`/api/bible/search?q=${encodeURIComponent(reference)}&version=${encodeURIComponent(version)}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Bible search failed.");
      const passage = (data.matches ?? []).find((match: BiblePassage) => match.verses.length > 0);
      if (!passage) throw new Error("The selected scripture was not found.");
      projectScripture(passage);
      setResults([passage]);
      setQuotations([]);
      setProjectionStatus(`Showing ${passage.reference.normalized} on the projector.`);
      setSearchError("");
    } catch (error) {
      setSearchError(error instanceof Error ? error.message : "Could not project the selected scripture.");
      setProjectionStatus("");
    } finally {
      setLoading(false);
    }
  }

  async function importBible(file: File | undefined) {
    if (!file) return;
    setImporting(true);
    setImportStatus("");
    try {
      const formData = new FormData();
      formData.set("file", file);
      const response = await fetch("/api/bible/import", { method: "POST", body: formData });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Bible import failed.");
      setImportStatus(`${result.abbreviation}: imported ${result.verseCount} verse records. License: ${result.licenseInformation}`);
      const translationResponse = await fetch("/api/bible/translations");
      if (!translationResponse.ok) throw new Error("Imported, but could not refresh the translation list.");
      const translationData = await translationResponse.json();
      setTranslations(translationData.translations ?? []);
      setVersion(result.abbreviation);
      localStorage.setItem("setting-bible-version", result.abbreviation);
    } catch (error) {
      setImportStatus(error instanceof Error ? error.message : "Bible import failed.");
    } finally {
      setImporting(false);
    }
  }

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-[1080px] min-w-0">
        <ScrollReveal>
        <section className="relative isolate overflow-hidden rounded-[24px] bg-[#17352b] px-6 py-7 text-[#f7f5ea] sm:px-9 sm:py-9">
          <Image
            src="/sermon-journal-hero.jpg"
            alt=""
            fill
            unoptimized
            sizes="(max-width: 1080px) 100vw, 1080px"
            className="object-cover object-center"
          />
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-10 bg-gradient-to-r from-[#10251e]/95 via-[#10251e]/80 to-[#10251e]/60" />
          <div className="relative z-20 flex items-center justify-between gap-5">
            <div className="max-w-[620px]">
              <div className="text-[9px] font-bold uppercase tracking-[0.2em] text-[#c8b580]">THE SCRIPTURE LIBRARY</div>
              <h2 className="editorial-heading mt-3 text-[34px] leading-[1.08] text-[#fbf8ee] sm:text-[42px]">Find the words<br className="hidden sm:block" /> that stay with us.</h2>
              <p className="mt-3 max-w-[440px] text-[12px] leading-5 text-[#bfcec2] sm:text-[13px] sm:leading-6">Search a passage in English or French, or find a verse from words you remember.</p>
            </div>
            <div className="hidden h-[92px] w-[92px] shrink-0 items-center justify-center rounded-full border border-[#d6bd86]/30 bg-white/[0.04] text-[#d6bd86] sm:flex">
              <BookOpen className="h-10 w-10" strokeWidth={1.2} />
            </div>
          </div>
        </section>
        </ScrollReveal>

        <ScrollReveal className="relative">
        <section className="relative mt-[-1px] rounded-b-[22px] border border-t-0 border-[#e7e3d8] bg-[#fffefa] p-4 shadow-[0_8px_24px_rgba(34,48,38,0.035)] sm:p-6">
          <label htmlFor="bible-search" className="mb-2 block text-[10px] font-bold uppercase tracking-[0.13em] text-[#777f74]">Passage or phrase</label>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_190px_auto] sm:gap-3">
            <div className="relative min-w-0">
              <Search className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#92998e]" />
              <input id="bible-search" value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => event.key === "Enter" && search()} placeholder="Try “John 3:16” or a phrase you remember" className="h-12 w-full min-w-0 rounded-xl border border-[#e7e3d8] bg-[#faf9f5] pl-11 pr-4 text-[12px] text-[#293a32] outline-none transition placeholder:text-[#a3a59b] focus:border-[#9ba98f] focus:bg-white" />
            </div>
            <select value={version} onChange={(event) => {
              setVersion(event.target.value);
              localStorage.setItem("setting-bible-version", event.target.value);
            }} aria-label="Bible translation" className="h-12 min-w-0 rounded-xl border border-[#e7e3d8] bg-[#faf9f5] px-3 text-[11px] font-semibold text-[#566258]">
              {translations.map((translation) => <option key={translation.value ?? translation.abbreviation} value={translation.value ?? translation.abbreviation}>{translation.abbreviation} · {translation.verse_count ? `${translation.verse_count.toLocaleString()} verses` : translation.name}</option>)}
            </select>
            <button onClick={search} disabled={loading} className="flex h-12 items-center justify-center gap-2 rounded-xl bg-[#17352b] px-6 text-[11px] font-bold text-white transition hover:bg-[#244b3b] disabled:opacity-50"><Search className="h-4 w-4" /> {loading ? "Searching..." : "Search scripture"}</button>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[9px] text-[#969a90]">
            <span>Search by reference or remembered words</span><span className="hidden h-1 w-1 rounded-full bg-[#c4b998] sm:block" /><span>English & French supported</span>
          </div>
        </section>
        </ScrollReveal>

        <ScrollReveal>
          <section className="mt-6 rounded-2xl border border-[#e7e3d8] bg-[#fffefa] p-5 shadow-[0_4px_18px_rgba(34,48,38,0.025)] sm:p-7">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h2 className="text-sm font-semibold text-[#3d4c40]">Choose a scripture</h2>
                <p className="mt-1 text-xs text-[#7c8378]">Select the testament, book, chapter, and verse to project it instantly.</p>
              </div>
              <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#9c8b66]">Old & New Testament</span>
            </div>
            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1.35fr_.7fr_.7fr_1fr_auto]">
              <label className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#777f74]">
                Bible version
                <select
                  value={version}
                  onChange={(event) => {
                    setVersion(event.target.value);
                    localStorage.setItem("setting-bible-version", event.target.value);
                  }}
                  className="mt-2 h-11 w-full rounded-xl border border-[#e7e3d8] bg-[#faf9f5] px-3 text-xs normal-case tracking-normal text-[#3d4c40]"
                >
                  {translations.map((translation) => (
                    <option key={translation.value ?? translation.abbreviation} value={translation.value ?? translation.abbreviation}>
                      {translation.abbreviation} · {translation.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#777f74]">
                Testament
                <select value={testament} onChange={(event) => {
                  setTestament(event.target.value as "Old Testament" | "New Testament");
                  setSelectedBook("");
                  setSelectedChapter("");
                  setSelectedVerse("");
                  setSelectedEndVerse("");
                }} className="mt-2 h-11 w-full rounded-xl border border-[#e7e3d8] bg-[#faf9f5] px-3 text-xs normal-case tracking-normal text-[#3d4c40]">
                  <option>Old Testament</option>
                  <option>New Testament</option>
                </select>
              </label>
              <label className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#777f74]">
                Book
                <select value={selectedBook} onChange={(event) => {
                  setSelectedBook(event.target.value);
                  setSelectedChapter("");
                  setSelectedVerse("");
                  setSelectedEndVerse("");
                }} className="mt-2 h-11 w-full rounded-xl border border-[#e7e3d8] bg-[#faf9f5] px-3 text-xs normal-case tracking-normal text-[#3d4c40]">
                  <option value="">Choose a book</option>
                  {testamentBooks.map((book) => <option key={book.book_number} value={book.english_name}>{book.english_name}</option>)}
                </select>
              </label>
              <label className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#777f74]">
                Chapter
                <select value={selectedChapter} disabled={!activeBook} onChange={(event) => {
                  setSelectedChapter(event.target.value);
                  setSelectedVerse("");
                  setSelectedEndVerse("");
                }} className="mt-2 h-11 w-full rounded-xl border border-[#e7e3d8] bg-[#faf9f5] px-3 text-xs normal-case tracking-normal text-[#3d4c40] disabled:opacity-50">
                  <option value="">Chapter</option>
                  {activeBook?.chapters.map((chapter) => <option key={chapter.chapter} value={chapter.chapter}>{chapter.chapter}</option>)}
                </select>
              </label>
              <label className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#777f74]">
                Verse
                <select value={selectedVerse} disabled={!selectedChapter} onChange={(event) => {
                  setSelectedVerse(event.target.value);
                  setSelectedEndVerse(event.target.value);
                }} className="mt-2 h-11 w-full rounded-xl border border-[#e7e3d8] bg-[#faf9f5] px-3 text-xs normal-case tracking-normal text-[#3d4c40] disabled:opacity-50">
                  <option value="">Verse</option>
                  {Array.from({ length: verseCount }, (_, index) => index + 1).map((verse) => <option key={verse} value={verse}>{verse}</option>)}
                </select>
              </label>
              <button type="button" onClick={projectSelectedReference} disabled={loading || !selectedVerse} className="mt-[26px] h-11 rounded-xl bg-[#17352b] px-5 text-[11px] font-bold text-white disabled:opacity-50">Project</button>
            </div>
            {selectedVerse && (
              <label className="mt-3 block max-w-[220px] text-[10px] font-bold uppercase tracking-[0.12em] text-[#777f74]">
                End verse (optional)
                <select value={selectedEndVerse} onChange={(event) => setSelectedEndVerse(event.target.value)} className="mt-2 h-10 w-full rounded-xl border border-[#e7e3d8] bg-[#faf9f5] px-3 text-xs normal-case tracking-normal text-[#3d4c40]">
                  {Array.from({ length: verseCount }, (_, index) => index + 1)
                    .filter((verse) => verse >= Number(selectedVerse))
                    .map((verse) => <option key={verse} value={verse}>{verse}</option>)}
                </select>
              </label>
            )}
          </section>
        </ScrollReveal>
        {searchError && <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{searchError}</p>}
        {projectionStatus && <p role="status" className="mt-4 text-xs font-medium text-[#597360]">{projectionStatus}</p>}
        <ScrollReveal className="mt-6 space-y-4">
          {results.map((result) => (
            <article key={result.reference.normalized} className="rounded-2xl border border-[#e7e3d8] bg-[#fffefa] p-5 shadow-[0_4px_18px_rgba(34,48,38,0.025)] sm:p-7">
              <div className="flex items-center gap-2.5">
                <span className="h-5 w-[2px] rounded-full bg-[#b79e69]" />
                <h3 className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#8e784d]">{result.reference.normalized}</h3>
                {result.translation && <span className="rounded-full bg-[#f3f0e6] px-2.5 py-1 text-[9px] font-semibold text-[#85816f]">{result.translation}</span>}
              </div>
              <div className="mt-4 space-y-3">
                {result.verses.map((verse) => <p key={verse.verse_number} className="text-[14px] leading-7 text-[#435047] sm:text-[15px]"><span className="mr-2 align-top text-[10px] font-bold text-[#9c8b66]">{verse.verse_number}</span>{verse.content}</p>)}
              </div>
              {result.copyright && <p className="mt-4 text-[10px] leading-4 text-[#969a90]">{result.copyright}</p>}
            </article>
          ))}
          {quotations.map((quotation) => (
            <article key={`${quotation.reference.normalized}-${quotation.translation}`} className="rounded-2xl border border-[#e7e3d8] bg-[#fffefa] p-5 shadow-[0_4px_18px_rgba(34,48,38,0.025)] sm:p-7">
              <div className="flex items-center justify-between gap-4">
                <h3 className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#8e784d]">{quotation.reference.normalized}</h3>
                <span className="rounded-full bg-[#f3f0e6] px-2.5 py-1 text-[9px] font-semibold text-[#85816f]">{typeof quotation.confidence === "number" ? `Quotation match · ${Math.round(quotation.confidence * 100)}%` : "Text match"} · {quotation.translation}</span>
              </div>
              <p className="mt-4 text-[14px] leading-7 text-[#435047] sm:text-[15px]">{quotation.content}</p>
              {quotation.copyright && <p className="mt-4 text-[10px] leading-4 text-[#969a90]">{quotation.copyright}</p>}
            </article>
          ))}
          {results.length === 0 && quotations.length === 0 && <div className="grid min-h-[190px] place-items-center rounded-2xl border border-dashed border-[#dcd8cc] bg-[#fbfaf6] px-5 text-center"><div><span className="mx-auto grid h-10 w-10 place-items-center rounded-xl bg-[#f0eee6] text-[#9a927d]"><BookOpen className="h-[18px] w-[18px]" strokeWidth={1.7} /></span><p className="mt-3 text-[12px] font-semibold text-[#5e695f]">Your next passage is one search away</p><p className="mt-1 text-[10px] text-[#9a9d93]">Enter a reference or phrase above to explore scripture.</p></div></div>}
        </ScrollReveal>

        <ScrollReveal>
        <section className="mt-6 flex flex-col gap-3 rounded-2xl border border-[#e7e3d8] bg-[#eeece3] p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="flex items-start gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#fffefa] text-[#8f7a4e]"><Upload className="h-4 w-4" /></span>
            <div>
              <h3 className="text-[11px] font-semibold text-[#3d4c40]">Bring your own licensed translation</h3>
              <p className="mt-1 max-w-[560px] text-[10px] leading-4 text-[#7c8378]">Import JSON to store it locally. Confirm that your translation license permits local storage and use.</p>
            </div>
          </div>
          <label className="flex h-10 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#d8d4c8] bg-[#fffefa] px-4 text-[10px] font-bold text-[#566258] transition hover:border-[#b8b09d] hover:bg-white">
            <Upload className="h-3.5 w-3.5" /> {importing ? "Importing…" : "Choose JSON"}
            <input type="file" accept=".json,application/json" disabled={importing} className="sr-only" onChange={(event) => {
              void importBible(event.target.files?.[0]);
              event.currentTarget.value = "";
            }} />
          </label>
          {importStatus && <p role="status" className="basis-full text-[10px] text-[#667168]">{importStatus}</p>}
        </section>
        </ScrollReveal>
      </div>
    </AppShell>
  );
}
