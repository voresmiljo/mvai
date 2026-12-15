export type StoredSource = {
  id: string;
  title: string;
  citation: string;
  lawSection: string;
  date: string;
  textSnippet: string;
  pdfUrl: string;
  pdfFileName: string;
  hasOriginal?: boolean;
  relevanceScore: number;
  sourceType?: string;
};

export type OmittedSource = {
  title: string;
  citation: string;
};

export type StoredMessage = {
  id: string;
  sender: "user" | "ai";
  timestamp: string;
  text: string;
  warning?: string;
  sources?: StoredSource[];
  omittedSources?: OmittedSource[];
  modelUsed?: string;
};

export type StoredDocument = {
  id: string;
  name: string;
  included: boolean;
  text?: string;
  personalData?: string;
  personalDataAccepted?: boolean;
};

export type StoredNote = {
  id: string;
  title: string;
  caseType: string;
  date: string;
  content: string;
  format: "docx" | "pdf";
  included: boolean;
};

export type CaseRoom = {
  messages: StoredMessage[];
  primaryFile: StoredDocument | null;
  supplementaryFiles: StoredDocument[];
  notes: StoredNote[];
  themes: string[];
  uploadConsentAt?: string;
  savedAt?: number;
};

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function source(value: unknown): StoredSource | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const id = text(row.id, 80);
  const title = text(row.title, 500);
  if (!id || !title) return null;
  const score = Number(row.relevanceScore);
  return {
    id,
    title,
    citation: text(row.citation, 400),
    lawSection: text(row.lawSection, 300),
    date: text(row.date, 40),
    textSnippet: text(row.textSnippet, 2000),
    pdfUrl: text(row.pdfUrl, 300),
    pdfFileName: text(row.pdfFileName, 180),
    hasOriginal: row.hasOriginal === true,
    relevanceScore: Number.isFinite(score) ? Math.max(0, Math.min(100, Math.round(score))) : 0,
    sourceType: text(row.sourceType, 40) || undefined,
  };
}

function omittedSource(value: unknown): OmittedSource | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const title = text(row.title, 180);
  if (!title) return null;
  return { title, citation: text(row.citation, 180) };
}

function message(value: unknown): StoredMessage | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const id = text(row.id, 80);
  const body = typeof row.text === "string" ? row.text.replace(/\u0000/g, "").slice(0, 8000) : "";
  if (!id || (row.sender !== "user" && row.sender !== "ai")) return null;
  const sources = Array.isArray(row.sources)
    ? row.sources.map(source).filter((item): item is StoredSource => item !== null).slice(0, 8)
    : undefined;
  const omittedSources = Array.isArray(row.omittedSources)
    ? row.omittedSources.map(omittedSource).filter((item): item is OmittedSource => item !== null).slice(0, 10)
    : [];
  return {
    id,
    sender: row.sender,
    timestamp: text(row.timestamp, 20),
    text: body,
    warning: text(row.warning, 500) || undefined,
    sources,
    omittedSources: omittedSources.length ? omittedSources : undefined,
    modelUsed: text(row.modelUsed, 40) || undefined,
  };
}

function keptMessage(stored: StoredMessage, incoming: StoredMessage): StoredMessage {
  if (incoming.text.length < stored.text.length) return stored;
  return {
    ...incoming,
    sources: incoming.sources?.length ? incoming.sources : stored.sources,
    omittedSources: incoming.omittedSources?.length ? incoming.omittedSources : stored.omittedSources,
    warning: incoming.warning || stored.warning,
    modelUsed: incoming.modelUsed || stored.modelUsed,
  };
}

// Gemningen har skåret de ældste beskeder fra. De skal blive i sagen.
export function keepsEarlierMessages(stored: StoredMessage[], incoming: StoredMessage[]): boolean {
  if (!stored.length || incoming.length >= stored.length) return false;
  const incomingIds = new Set(incoming.map((item) => item.id));
  let start = 0;
  while (start < stored.length && !incomingIds.has(stored[start].id)) start++;
  if (start === 0) return false;
  let at = 0;
  for (let index = start; index < stored.length; index++) {
    const id = stored[index].id;
    while (at < incoming.length && incoming[at].id !== id) {
      if (stored.some((item) => item.id === incoming[at].id)) return false;
      at++;
    }
    if (at >= incoming.length) return false;
    at++;
  }
  return true;
}

// Samme besked beholdes. En kortere udgave erstatter ikke svaret, og en ny besked lægges til.
export function mergeRoomMessages(stored: StoredMessage[], incoming: StoredMessage[]): StoredMessage[] {
  const storedIds = new Set(stored.map((item) => item.id));
  const merged = stored.map((item) => {
    const next = incoming.find((candidate) => candidate.id === item.id);
    return next ? keptMessage(item, next) : item;
  });
  for (const item of incoming) {
    if (!storedIds.has(item.id)) merged.push(item);
  }
  return merged;
}

export function rememberedPersonalDataFile<T extends { personalData?: string; personalDataAccepted?: boolean; included: boolean }>(
  file: T,
  uploadConfirmed: boolean
): T {
  if (!uploadConfirmed || !file.personalData || file.personalDataAccepted) return file;
  return { ...file, included: true, personalData: undefined, personalDataAccepted: true };
}

function document(value: unknown): StoredDocument | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const name = text(row.name, 180);
  if (!name) return null;
  const body = typeof row.text === "string" ? row.text.replace(/\u0000/g, "").trim().slice(0, 40000) : "";
  const accepted = row.personalDataAccepted === true;
  const pending = accepted ? "" : text(row.personalData, 120);
  return {
    id: text(row.id, 80) || `dok-${name.slice(0, 24)}`,
    name,
    personalData: pending || undefined,
    personalDataAccepted: accepted || undefined,
    included: pending ? false : row.included !== false,
    text: pending ? undefined : body || undefined,
  };
}

function note(value: unknown): StoredNote | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const id = text(row.id, 80);
  const content = typeof row.content === "string" ? row.content.replace(/\u0000/g, "").slice(0, 8000) : "";
  if (!id || !content) return null;
  return {
    id,
    title: text(row.title, 120) || "Output",
    caseType: text(row.caseType, 80),
    date: text(row.date, 40),
    content,
    format: row.format === "pdf" ? "pdf" : "docx",
    included: row.included === true,
  };
}

const ROOM_LIMIT = 350000;
export const ROOM_SAVE_LIMIT = 340000;

function documentWithoutText(file: StoredDocument): StoredDocument {
  return {
    id: file.id,
    name: file.name,
    included: file.included,
    personalData: file.personalData,
    personalDataAccepted: file.personalDataAccepted,
  };
}

function shrinkRoom(room: CaseRoom, messages: number, messageText: number, noteText: number, keepSources: boolean): CaseRoom {
  return {
    ...room,
    primaryFile: room.primaryFile ? documentWithoutText(room.primaryFile) : null,
    supplementaryFiles: room.supplementaryFiles.map(documentWithoutText),
    messages: room.messages.slice(-messages).map((item) => ({
      ...item,
      text: item.text.slice(0, messageText),
      sources: keepSources ? item.sources : undefined,
    })),
    notes: room.notes.map((item) => ({ ...item, content: item.content.slice(0, noteText) })),
  };
}

// Teksten kan fyldes op, så hele sagen afvises. Output og flueben skal med, også når teksten må udelades.
export function caseRoomPayload(room: CaseRoom, max = ROOM_LIMIT): string {
  const candidates = [
    room,
    shrinkRoom(room, 160, 8000, 8000, true),
    shrinkRoom(room, 160, 8000, 4000, false),
    shrinkRoom(room, 160, 1500, 1000, false),
    shrinkRoom(room, 80, 4000, 2000, false),
    shrinkRoom(room, 40, 8000, 8000, true),
    shrinkRoom(room, 12, 2000, 4000, false),
    shrinkRoom(room, 6, 800, 2000, false),
    shrinkRoom(room, 2, 200, 800, false),
  ];
  for (const candidate of candidates) {
    const payload = JSON.stringify(candidate);
    if (payload.length <= max) return payload;
  }
  return JSON.stringify(candidates[candidates.length - 1]);
}

let roomSaveSeq = 0;

export function prepareRoomSave(
  value: unknown,
  max = ROOM_SAVE_LIMIT
): { canonical: string; stamped: string } | null {
  const clean = sanitizeCaseRoom(value);
  if (!clean) return null;
  const canonical = caseRoomPayload({ ...clean, savedAt: undefined }, max);
  roomSaveSeq += 1;
  const stamped = JSON.stringify({ ...JSON.parse(canonical), savedAt: Date.now() * 1000 + (roomSaveSeq % 1000) });
  return { canonical, stamped };
}

export function sanitizeCaseRoom(value: unknown): CaseRoom | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const messages = Array.isArray(row.messages)
    ? row.messages.map(message).filter((item): item is StoredMessage => item !== null).slice(-160)
    : [];
  if (!messages.length) return null;
  return {
    messages,
    primaryFile: document(row.primaryFile),
    supplementaryFiles: Array.isArray(row.supplementaryFiles)
      ? row.supplementaryFiles.map(document).filter((item): item is StoredDocument => item !== null).slice(0, 20)
      : [],
    notes: Array.isArray(row.notes)
      ? row.notes.map(note).filter((item): item is StoredNote => item !== null).slice(0, 20)
      : [],
    themes: [],
    uploadConsentAt: text(row.uploadConsentAt, 40) || undefined,
    savedAt: typeof row.savedAt === "number" && Number.isFinite(row.savedAt) ? row.savedAt : undefined,
  };
}

export function parseCaseRoom(raw: string | null | undefined): CaseRoom | null {
  if (!raw || !raw.startsWith("{")) return null;
  try {
    return sanitizeCaseRoom(JSON.parse(raw));
  } catch {
    return null;
  }
}
