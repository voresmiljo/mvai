const WORD_COUNT: Record<string, number> = {
  en: 1,
  et: 1,
  to: 2,
  tre: 3,
  fire: 4,
  fem: 5,
  seks: 6,
  syv: 7,
  otte: 8,
  ni: 9,
  ti: 10,
};

function requestedCount(text: string): number | null {
  const match = text.match(
    /\b(\d{1,2}|en|et|to|tre|fire|fem|seks|syv|otte|ni|ti)\b(?=\s+(?:seneste\s+)?(?:dokument|fil|kilde))/i
  );
  if (!match) return null;
  const raw = match[1].toLowerCase();
  const value = WORD_COUNT[raw] ?? Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 24) return null;
  return value;
}

const COUNT_WORD = ["", "én", "to", "tre", "fire", "fem", "seks", "syv", "otte", "ni", "ti"];

function countWord(count: number): string {
  return COUNT_WORD[count] || String(count);
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] || "";
  if (names.length === 2) return `${names[0]} og ${names[1]}`;
  return `${names.slice(0, -1).join(", ")} og ${names[names.length - 1]}`;
}

const RECENT_FILLER = new Set([
  "netop",
  "lige",
  "senest",
  "seneste",
  "nyeste",
  "nye",
  "dokument",
  "dokumenter",
  "dokumentet",
  "dokumenterne",
  "fil",
  "filer",
  "filen",
  "filerne",
  "kilde",
  "kilder",
  "kilden",
  "kilderne",
  "kildeupload",
  "lagt",
  "disse",
  "denne",
  "dette",
  "hvilke",
  "hvilken",
  "mine",
  "beskriv",
  "beskrive",
  "omhandler",
  "handler",
  "overblik",
  "indholdet",
  "gennemga",
  "gennemgaa",
  "fortael",
  "vis",
  "viser",
]);

function foldedWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/æ/g, "ae")
    .replace(/ø/g, "oe")
    .replace(/å/g, "aa")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length >= 4);
}

function isRecentFiller(word: string): boolean {
  return RECENT_FILLER.has(word) || /^upl[oa]+d/.test(word) || word in WORD_COUNT;
}

const COUNT_NEAR_UPLOAD =
  /\b(\d{1,2}|én|en|et|to|tre|fire|fem|seks|syv|otte|ni|ti)\b.{0,48}(?:upl[oa]+d\w*|lagt op)|(?:upl[oa]+d\w*|lagt op).{0,48}\b(\d{1,2}|én|en|et|to|tre|fire|fem|seks|syv|otte|ni|ti)\b/i;

export function latestUploadCount(message: string): number | null {
  const text = message.replace(/\s+/g, " ").trim();
  if (!text || text.length > 220) return null;
  if (asksForUploadedFiles(text)) return null;
  if (!/(?:upl[oa]+d\w*|lagt op)/i.test(text)) return null;
  const match = text.match(COUNT_NEAR_UPLOAD);
  if (match) {
    const raw = (match[1] || match[2] || "").toLowerCase();
    const key = raw === "én" ? "en" : raw;
    const value = WORD_COUNT[key] ?? Number(key);
    if (!Number.isInteger(value) || value < 1 || value > 24) return null;
    return value;
  }
  if (/\b(?:den|det)\b/i.test(text)) return 1;
  return null;
}

export function describesLatestUploads(message: string): number | null {
  const count = latestUploadCount(message);
  if (!count) return null;
  const text = message.replace(/\s+/g, " ").trim();
  const topic = foldedWords(text).filter((word) => !isRecentFiller(word));
  return topic.length ? null : count;
}

export function newestUploadNames(names: string[], count: number): string[] {
  return names.map((name) => name.trim()).filter(Boolean).slice(-count);
}

export function asksForUploadedFiles(message: string): boolean {
  const text = message.replace(/\s+/g, " ").trim();
  if (!text || text.length > 500) return false;
  if (!/(?:upl[oa]+d\w*|lagt op|kildeupload)/i.test(text)) return false;
  return /(?:hvilke|hvilken)\s+(?:(?:\d{1,2}|en|et|to|tre|fire|fem|seks|syv|otte|ni|ti|seneste)\s+)?(?:dokument|fil|kilde)/i.test(
    text
  );
}

export function uploadListAnswer(message: string, names: string[]): string | null {
  if (!asksForUploadedFiles(message)) return null;
  const text = message.replace(/\s+/g, " ").trim();
  const files = names.map((name) => name.trim()).filter(Boolean).slice(0, 24);
  const count = requestedCount(text);
  const newest = /senest/i.test(text);
  if (files.length === 0) return "Der er ingen kilder i kildeupload.";
  if (count && files.length < count) {
    if (files.length === 1) return `Der er kun én kilde i kildeupload: ${files[0]}.`;
    return `Der er kun ${files.length} kilder i kildeupload: ${joinNames(files)}.`;
  }
  const picked = !count ? files : newest ? files.slice(-count) : files.slice(0, count);
  const shown = newest ? [...picked].reverse() : picked;
  if (shown.length === 1) {
    return newest ? `Den seneste kilde i kildeupload er ${shown[0]}.` : `Kilden i kildeupload er ${shown[0]}.`;
  }
  if (newest && count) return `De ${countWord(shown.length)} seneste kilder i kildeupload er ${joinNames(shown)}.`;
  return `Kilderne i kildeupload er ${joinNames(shown)}.`;
}
