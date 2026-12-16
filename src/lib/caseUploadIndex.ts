import type { DocumentPage } from "@/lib/documentText";
import { getSessionUser } from "@/lib/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { RetrievedSource } from "@/lib/vectorSearch";
import { asksAboutUploads, chunksFromPages, nameOverlap, overviewChunks, searchChunksFromPages, selectUploadChunks, type UploadChunk } from "@/lib/uploadChunks";
import { describesLatestUploads } from "@/lib/uploadList";
import OpenAI from "openai";

const CASE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type CaseUploadFile = {
  id: string;
  name: string;
  pages: DocumentPage[];
};

export function isCaseUuid(value: string): boolean {
  return CASE_ID.test(value);
}

function pageLabel(page: number | null): string {
  return page ? `s. ${page}` : "uden sidetal";
}

export function uploadChunkSource(chunk: UploadChunk, score = 0): RetrievedSource {
  return {
    id: `sagsakt-${chunk.fileId}-${chunk.page ?? "x"}-${chunk.part}`,
    title: chunk.fileName,
    citation: chunk.page ? `${chunk.fileName}, s. ${chunk.page}` : chunk.fileName,
    lawSection: pageLabel(chunk.page),
    date: "",
    textSnippet: chunk.content,
    pdfUrl: "",
    pdfFileName: chunk.fileName,
    hasOriginal: false,
    relevanceScore: score,
    sourceType: "sagsakt",
  };
}

function embedInput(chunk: UploadChunk): string {
  return `${chunk.fileName}. ${pageLabel(chunk.page)}. ${chunk.content}`.slice(0, 8000);
}

async function ownCase(caseId: string): Promise<{ userId: string; client: NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>> } | null> {
  if (!isCaseUuid(caseId)) return null;
  const user = await getSessionUser();
  const client = await createSupabaseServerClient();
  if (!user || !client) return null;
  const { data, error } = await client.from("cases").select("id").eq("id", caseId).maybeSingle();
  if (error || !data) return null;
  return { userId: user.id, client };
}

export async function replaceCaseUploadChunks(input: {
  caseId: string;
  fileId: string;
  fileName: string;
  pages: DocumentPage[];
}): Promise<{ indexed: number } | { error: string }> {
  const owned = await ownCase(input.caseId);
  if (!owned) return { error: "Sagen kan ikke indekseres." };
  const chunks = chunksFromPages(input.fileId, input.fileName, input.pages);
  const removed = await owned.client
    .from("case_upload_chunks")
    .delete()
    .eq("case_id", input.caseId)
    .eq("file_id", input.fileId);
  if (removed.error) return { error: removed.error.message };
  if (!chunks.length) return { indexed: 0 };

  const apiKey = process.env.OPENAI_API_KEY?.trim();
  let vectors: (number[] | null)[] = chunks.map(() => null);
  if (apiKey) {
    try {
      const openai = new OpenAI({ apiKey, timeout: 60_000 });
      const embeddedVectors: number[][] = [];
      for (let start = 0; start < chunks.length; start += 32) {
        const batch = chunks.slice(start, start + 32);
        const embedded = await openai.embeddings.create({
          model: "text-embedding-3-small",
          input: batch.map(embedInput),
        });
        const ordered = [...embedded.data].sort((left, right) => left.index - right.index);
        embeddedVectors.push(...ordered.map((item) => item.embedding));
      }
      if (embeddedVectors.length === chunks.length) vectors = embeddedVectors;
    } catch (err) {
      console.warn("Sagsakt kunne ikke indlejres:", err);
    }
  }

  const inserted = await owned.client.from("case_upload_chunks").insert(
    chunks.map((chunk, index) => ({
      user_id: owned.userId,
      case_id: input.caseId,
      file_id: chunk.fileId,
      file_name: chunk.fileName,
      page: chunk.page,
      part: chunk.part,
      content: chunk.content,
      embedding: vectors[index],
    }))
  );
  if (inserted.error) return { error: inserted.error.message };
  return { indexed: chunks.length };
}

export async function removeCaseUploadChunks(caseId: string, fileId: string): Promise<void> {
  const owned = await ownCase(caseId);
  if (!owned) return;
  await owned.client.from("case_upload_chunks").delete().eq("case_id", caseId).eq("file_id", fileId);
}

async function vectorHits(caseId: string, fileIds: string[], question: string): Promise<RetrievedSource[] | null> {
  const owned = await ownCase(caseId);
  if (!owned || !fileIds.length) return [];
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) return [];
  try {
    const openai = new OpenAI({ apiKey, timeout: 20_000 });
    const embedded = await openai.embeddings.create({
      model: "text-embedding-3-small",
      input: question.trim().slice(0, 8000),
    });
    const vector = embedded.data[0]?.embedding;
    if (!vector) return [];
    const { data, error } = await owned.client.rpc("match_case_uploads", {
      query_embedding: vector,
      match_threshold: 0.45,
      match_count: 8,
      filter_case: caseId,
      filter_files: fileIds,
    });
    if (error) {
      console.warn("Sagsaktssøgning sprunget over:", error.message);
      return null;
    }
    if (!Array.isArray(data)) return [];
    return data.map((row: {
      file_id: string;
      file_name: string;
      page: number | null;
      part: number;
      content: string;
      similarity: number;
    }) =>
      uploadChunkSource(
        {
          fileId: row.file_id,
          fileName: row.file_name,
          page: row.page,
          part: row.part,
          content: row.content,
        },
        Math.round((row.similarity || 0) * 100)
      )
    );
  } catch (err) {
    console.warn("Sagsaktssøgning sprunget over:", err);
    return null;
  }
}

const CASE_FILE_CAP = 24;
const CASE_SOURCE_CAP = 12;

function belongsToFile(source: RetrievedSource, fileId: string): boolean {
  return source.id.startsWith(`sagsakt-${fileId}-`);
}

function samePassage(left: RetrievedSource, right: RetrievedSource): boolean {
  return left.pdfFileName === right.pdfFileName && left.lawSection === right.lawSection && left.textSnippet === right.textSnippet;
}

export type StoredUploadChunk = {
  fileId: string;
  fileName: string;
  page: number | null;
  part: number;
  content: string;
};

export function chunksByFile(files: { id: string }[], rows: StoredUploadChunk[]): Map<string, UploadChunk[]> {
  const grouped = new Map<string, UploadChunk[]>();
  for (const row of rows) {
    if (!row.content.trim()) continue;
    const list = grouped.get(row.fileId) || [];
    list.push({
      fileId: row.fileId,
      fileName: row.fileName,
      page: row.page,
      part: row.part,
      content: row.content,
    });
    grouped.set(row.fileId, list);
  }
  for (const list of grouped.values()) {
    list.sort((left, right) => (left.page ?? 0) - (right.page ?? 0) || left.part - right.part);
  }
  const byFile = new Map<string, UploadChunk[]>();
  for (const file of files) byFile.set(file.id, grouped.get(file.id) || []);
  return byFile;
}

async function loadStoredChunks(caseId: string, fileIds: string[]): Promise<StoredUploadChunk[]> {
  const owned = await ownCase(caseId);
  if (!owned || !fileIds.length) return [];
  const { data, error } = await owned.client
    .from("case_upload_chunks")
    .select("file_id, file_name, page, part, content")
    .eq("case_id", caseId)
    .in("file_id", fileIds)
    .limit(960);
  if (error || !Array.isArray(data)) {
    console.warn("Gemte chunks kunne ikke hentes:", error?.message);
    return [];
  }
  return data
    .map((row: { file_id?: unknown; file_name?: unknown; page?: unknown; part?: unknown; content?: unknown }) => ({
      fileId: typeof row.file_id === "string" ? row.file_id : "",
      fileName: typeof row.file_name === "string" ? row.file_name : "",
      page: typeof row.page === "number" ? row.page : null,
      part: typeof row.part === "number" ? row.part : 0,
      content: typeof row.content === "string" ? row.content : "",
    }))
    .filter((row) => row.fileId && row.content.trim());
}

export async function caseActSources(input: {
  question: string;
  caseId: string;
  files: CaseUploadFile[];
  overview?: boolean;
  whole?: boolean;
}): Promise<RetrievedSource[]> {
  const files = input.files.filter((file) => file.id && file.name).slice(0, CASE_FILE_CAP);
  if (!files.length) return [];
  const missing = files.filter((file) => !file.pages.length).map((file) => file.id);
  const stored = chunksByFile(files, missing.length ? await loadStoredChunks(input.caseId, missing) : []);
  const fileChunks = (file: CaseUploadFile): UploadChunk[] =>
    file.pages.length ? searchChunksFromPages(file.id, file.name, file.pages) : stored.get(file.id) || [];
  if (input.whole) {
    const picked: RetrievedSource[] = [];
    for (const file of files) {
      const chunks = file.pages.length
        ? chunksFromPages(file.id, file.name, file.pages, Number.MAX_SAFE_INTEGER)
        : stored.get(file.id) || [];
      for (const chunk of chunks) picked.push(uploadChunkSource(chunk, 80));
    }
    return picked;
  }
  if (input.overview || asksAboutUploads(input.question) || describesLatestUploads(input.question) !== null) {
    const groups = files.map((file) => overviewChunks(fileChunks(file), 2));
    const depth = groups.reduce((max, group) => Math.max(max, group.length), 0);
    const picked: RetrievedSource[] = [];
    for (let slot = 0; slot < depth && picked.length < CASE_SOURCE_CAP; slot += 1) {
      for (const group of groups) {
        const chunk = group[slot];
        if (!chunk) continue;
        picked.push(uploadChunkSource(chunk, 80));
        if (picked.length >= CASE_SOURCE_CAP) return picked;
      }
    }
    return picked;
  }
  const ordered = files
    .map((file, index) => ({ file, index }))
    .sort((left, right) => nameOverlap(input.question, right.file.name) - nameOverlap(input.question, left.file.name) || right.index - left.index)
    .map((item) => item.file);
  const local = ordered.flatMap((file) => fileChunks(file));
  const fallback = () =>
    selectUploadChunks(input.question, local, 4, true).map((chunk, index) =>
      uploadChunkSource(chunk, Math.max(40, 80 - index * 10))
    );
  if (!isCaseUuid(input.caseId)) return fallback();

  const found = await vectorHits(input.caseId, ordered.map((file) => file.id), input.question);
  const vectorHitsFor = found || [];
  const groups: RetrievedSource[][] = [];
  for (const file of ordered) {
    const chunks = fileChunks(file);
    const matched = selectUploadChunks(input.question, chunks, 2, true);
    const fromText = matched.map((chunk) => uploadChunkSource(chunk, 70));
    const fromVector = vectorHitsFor.filter((source) => belongsToFile(source, file.id)).slice(0, 2);
    const group: RetrievedSource[] = [];
    for (const source of [...fromText, ...fromVector]) {
      if (group.some((kept) => samePassage(kept, source))) continue;
      group.push(source);
      if (group.length >= 2) break;
    }
    if (group.length) groups.push(group);
  }
  if (!groups.length) return found && found.length ? found.slice(0, 4) : fallback();

  const picked: RetrievedSource[] = [];
  for (let slot = 0; slot < 2 && picked.length < CASE_SOURCE_CAP; slot += 1) {
    for (const group of groups) {
      const source = group[slot];
      if (!source || picked.includes(source)) continue;
      picked.push(source);
      if (picked.length >= CASE_SOURCE_CAP) break;
    }
  }
  return picked;
}
