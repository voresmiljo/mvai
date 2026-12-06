import { SEARCH_WAIT_MS } from "@/lib/functionDuration";
import { originalSourceIds } from "@/lib/sourceOriginals";
import { partitionLegalSources } from "@/lib/sourceRank";
import { supabase } from "@/lib/supabase";
import OpenAI from "openai";

export interface RetrievedSource {
  id: string;
  title: string;
  citation: string;
  lawSection: string;
  date: string;
  textSnippet: string;
  pdfUrl: string;
  pdfFileName: string;
  hasOriginal: boolean;
  relevanceScore: number;
  sourceType?: string;
}

export type LegalSearchResult = {
  sources: RetrievedSource[];
  omitted: RetrievedSource[];
};

const EMPTY_SEARCH: LegalSearchResult = { sources: [], omitted: [] };

export async function searchSupabaseLegalSources(
  prompt: string,
  scope: "projekt" | "plan",
  themes: string[] = [],
  signal?: AbortSignal
): Promise<LegalSearchResult> {
  if (!supabase) {
    return EMPTY_SEARCH;
  }

  // 1. Forsøg semantisk vektorsøgning via OpenAI embeddings, hvis OPENAI_API_KEY er aktiv
  if (process.env.OPENAI_API_KEY) {
    try {
      const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, timeout: SEARCH_WAIT_MS });
      
      const embeddingResponse = await openai.embeddings.create(
        {
          model: "text-embedding-3-small",
          input: prompt.trim(),
        },
        { signal }
      );

      const vector = embeddingResponse.data[0]?.embedding;
      if (vector) {
        const { data, error } = await supabase.rpc("match_legal_sources", {
          query_embedding: vector,
          match_threshold: 0.45,
          match_count: 15,
          filter_themes: themes,
          filter_scope: scope,
        });

        if (!error && data && Array.isArray(data) && data.length > 0) {
          const ranked = partitionLegalSources(prompt, data.map((row: {
            id: string;
            title: string;
            citation: string;
            law_section: string;
            content: string;
            source_type?: string;
            pdf_file_name: string;
            pdf_url: string;
            theme?: string | null;
            metadata?: { date?: string };
            similarity: number;
          }) => ({
            id: row.id,
            title: row.title,
            citation: row.citation,
            lawSection: row.law_section,
            date: row.metadata?.date || "Gældende praksis",
            textSnippet: row.content,
            pdfUrl: "",
            pdfFileName: row.pdf_file_name || "retskilde.pdf",
            hasOriginal: false,
            relevanceScore: Math.round(row.similarity * 100),
            sourceType: row.source_type || "",
            theme: row.theme ?? null,
          })));
          return finishSearch(ranked);
        }
      }
    } catch (err) {
      if (signal?.aborted) return EMPTY_SEARCH;
      console.warn("Vector embedding search skipped, falling back to text query:", err);
    }
  }

  if (signal?.aborted) return EMPTY_SEARCH;

  // 2. Direkte metadata- og tekstsøgning i Supabase (hvis vektorsøgning ikke returnerer noget)
  try {
    let query = supabase
      .from("legal_sources")
      .select("id, title, citation, law_section, content, source_type, pdf_file_name, pdf_url, metadata, theme, scope")
      .limit(15);

    if (themes.length > 0) {
      query = query.in("theme", themes);
    } else {
      query = query.is("theme", null);
    }

    const { data, error } = await query;
    if (!error && data && Array.isArray(data) && data.length > 0) {
      const ranked = partitionLegalSources(prompt, data.map((row) => ({
        id: row.id,
        title: row.title,
        citation: row.citation,
        lawSection: row.law_section || "",
        date: row.metadata?.date || "Ajourført",
        textSnippet: row.content,
        pdfUrl: "",
        pdfFileName: row.pdf_file_name || "retskilde.pdf",
        hasOriginal: false,
        relevanceScore: 92,
        sourceType: row.source_type || "",
        theme: row.theme ?? null,
      })));
      return finishSearch(ranked);
    }
  } catch (err) {
    console.error("Supabase direct query error:", err);
  }

  return EMPTY_SEARCH;
}

async function finishSearch<T extends RetrievedSource & { theme?: string | null }>(ranked: {
  kept: T[];
  omitted: T[];
}): Promise<LegalSearchResult> {
  const [sources, omitted] = await Promise.all([
    withOriginals(ranked.kept.map(withoutTheme)),
    withOriginals(ranked.omitted.map(withoutTheme)),
  ]);
  return { sources, omitted };
}

function withoutTheme<T extends { theme?: string | null }>(source: T): Omit<T, "theme"> {
  const { theme, ...rest } = source;
  void theme;
  return rest;
}

async function withOriginals(sources: RetrievedSource[]): Promise<RetrievedSource[]> {
  const archived = await originalSourceIds(sources.map((source) => source.id));
  return sources.map((source) => ({
    ...source,
    hasOriginal: archived.has(source.id),
    pdfUrl: archived.has(source.id) ? `/api/sources/${source.id}/original` : "",
  }));
}
