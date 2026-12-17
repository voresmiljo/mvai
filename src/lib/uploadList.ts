import { asksAboutUploads, nameOverlap } from "@/lib/uploadChunks";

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
  "hvad",
  "siger",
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

const COUNT_WORD_RE = "\\d{1,2}|én|en|et|to|tre|fire|fem|seks|syv|otte|ni|ti";
const COUNT_NEAR_UPLOAD = new RegExp(
  `\\b(${COUNT_WORD_RE})\\b.{0,48}(?:upl[oa]+d\\w*|lagt op)|(?:upl[oa]+d\\w*|lagt op).{0,48}\\b(${COUNT_WORD_RE})\\b`,
  "i"
);
const LATEST_COUNT = new RegExp(
  `\\b(?:seneste|nyeste|sidste)\\s+(${COUNT_WORD_RE})\\b|\\b(${COUNT_WORD_RE})\\s+(?:seneste|nyeste|sidste)\\b`,
  "i"
);

function parseCount(raw: string): number | null {
  const key = raw.toLowerCase() === "én" ? "en" : raw.toLowerCase();
  const value = WORD_COUNT[key] ?? Number(key);
  if (!Number.isInteger(value) || value < 1 || value > 24) return null;
  return value;
}

function foldLabel(value: string): string {
  return value.toLowerCase().replace(/æ/g, "ae").replace(/ø/g, "oe").replace(/å/g, "aa");
}

export function latestUploadCount(message: string): number | null {
  const text = message.replace(/\s+/g, " ").trim();
  if (!text || text.length > 240) return null;
  if (asksForUploadedFiles(text)) return null;
  if (/(?:upl[oa]+d\w*|lagt op)/i.test(text)) {
    const match = text.match(COUNT_NEAR_UPLOAD);
    if (match) return parseCount(match[1] || match[2] || "");
    if (/\b(?:den|det)\b/i.test(text)) return 1;
  }
  if (!/(?:kilde|filer?|dokument|bilag)/i.test(text)) return null;
  const recent = text.match(LATEST_COUNT);
  if (!recent) return null;
  return parseCount(recent[1] || recent[2] || "");
}

export function filesNamedInQuestion(message: string, names: string[]): string[] {
  const asked = foldLabel(message);
  return names.filter((name) => {
    const stem = foldLabel(name);
    const bilag = stem.match(/bilag\s*(\d+)/);
    if (bilag && new RegExp(`\\bbilag\\s*${bilag[1]}(?!\\d)`).test(asked)) return true;
    return nameOverlap(message, name) >= 2;
  });
}

export type UploadResearch = {
  names: string[] | null;
  overview: boolean;
  skipLegal: boolean;
};

// To generelle undtagelser. Ellers søges alle tilvalgte kilder og mapper.
// 1. Spørgsmålet udpeger et udsnit: det nævner filerne, eller det tæller de seneste uploadede kilder.
// 2. Spørgsmålet kun handler om, hvad kilderne er. Så læses de som overblik, og mapperne søges ikke.
export function uploadResearch(message: string, names: string[]): UploadResearch {
  const clean = names.map((name) => name.trim()).filter(Boolean);
  const latest = latestUploadCount(message);
  const pinned = latest ? newestUploadNames(clean, latest) : [];
  const named = pinned.length ? [] : filesNamedInQuestion(message, clean);
  const chosen = pinned.length ? pinned : named;
  const nameWords = new Set(chosen.flatMap((name) => foldedWords(name)));
  const extraTopic = foldedWords(message).some(
    (word) => !isRecentFiller(word) && !nameWords.has(word) && word !== "bilag" && !/^\d+$/.test(word)
  );
  const aboutTheSources = asksAboutUploads(message) || describesLatestUploads(message) !== null || (chosen.length > 0 && !extraTopic);
  return {
    names: chosen.length ? chosen : null,
    overview: aboutTheSources,
    skipLegal: aboutTheSources || chosen.length > 0,
  };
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

export function uploadStamp(id: string): number {
  const match = id.match(/(\d{10,})/);
  return match ? Number(match[1]) : 0;
}

// Ældste først. Tidspunktet ligger i id. Den primære kilde står ikke først af den grund.
export function chronologicalFiles<T extends { id: string; name: string }>(files: T[]): T[] {
  return files
    .map((file, index) => ({ file, index, stamp: uploadStamp(file.id) }))
    .filter((item) => item.file.name.trim())
    .sort((left, right) => left.stamp - right.stamp || left.index - right.index)
    .map((item) => item.file);
}

export function chronologicalNames(files: { id: string; name: string }[]): string[] {
  return chronologicalFiles(files).map((file) => file.name.trim());
}

export type LocalUploadScope = {
  names: string[] | null;
  folders: false;
  overview: true;
  whole?: boolean;
};

const ONE_SOURCE =
  /(?:fortæl|forklar|beskriv|gennemg|overblik|opsummer|resum|gennemlæs|læs den|læs det|omhandler|handler om|indhold|essens|pointen|relat|sammenh|passer|høre til|hører til|hvad (?:er|handler|omhandler|går))/i;

// Hensigten er én kilde: den, der lige er lagt op, eller den ene kilde, spørgsmålet nævner.
function asksAboutOneSource(text: string): boolean {
  if (/\bom (?:den|det)(?:\s+(?:her|nye|seneste|nyeste|sidste))?(?:\s*[?.!,]|\s+og\b|\s*$)/i.test(text)) return true;
  if (/\b(?:kilden|dokumentet|filen|bilaget)\b/i.test(text)) return true;
  if (/(?:lagt op|l[æa]gge op|upl[oa]+d\w*)/i.test(text) && /\b(?:den|det|en|et)\b/i.test(text)) return true;
  if (/\b(?:den|det|en|et)\s+(?:nye|seneste|nyeste|sidste)\s+(?:kilde|dokument|fil|bilag)\b/i.test(text)) return true;
  if (/\b(?:ny|seneste|sidste|nyeste)\s+(?:kilde|dokument|fil|bilag)\b/i.test(text)) return true;
  if (/\bhvad er det for\b/i.test(text) && /(?:kilde|dokument|fil|bilag)/i.test(text)) return true;
  return false;
}

function portraitCount(text: string): number | null {
  const recent = text.match(LATEST_COUNT);
  if (recent) return parseCount(recent[1] || recent[2] || "");
  if (/(?:upl[oa]+d\w*|lagt op)/i.test(text)) {
    const match = text.match(COUNT_NEAR_UPLOAD);
    if (match) return parseCount(match[1] || match[2] || "");
    if (/\b(?:den|det)\b/i.test(text)) return 1;
  }
  return null;
}

// «Fortæl om den» og «forklar de seneste tre kilder» læser de kilder helt.
export function aboutTheNewSource(message: string, names: string[]): string[] {
  const text = message.replace(/\s+/g, " ").trim();
  const clean = names.map((name) => name.trim()).filter(Boolean);
  if (!text || text.length > 700 || !clean.length) return [];
  if (/\bhvilke\b/i.test(text)) return [];
  if (asksForUploadedFiles(text)) return [];
  if (!ONE_SOURCE.test(text)) return [];
  const count = portraitCount(text);
  if (count !== null && count > 1 && /(?:kilde|dokument|fil|bilag)/i.test(text)) {
    return newestUploadNames(clean, count);
  }
  if (/\b(?:to|tre|flere|disse|begge)\b/i.test(text)) return [];
  if (/\bkilder\b/i.test(text) && !/\b(?:den|det|denne)\b/i.test(text)) return [];
  if (count !== null && count !== 1) return [];
  const named = filesNamedInQuestion(text, clean);
  if (named.length === 1) return named;
  if (named.length > 1) return [];
  if (!asksAboutOneSource(text)) return [];
  return clean.slice(-1);
}

// Spørgsmålet handler om kilderne i kildeupload. Et emne i kilderne ændrer ikke søgningen.
// Sagen, retten, loven eller de øvrige kilder gør, at der søges i alle tilvalgte kilder og mapper.
const BEYOND_THE_UPLOADS =
  /relat|sammenh[æa]ng|\bmin sag\b|\bsagen\b|i forhold til|grundmapp|temamapp|øvrige kilder|andre kilder|lovgrundlag|retsgrundlag|direktiv|bekendtgørelse|miljøvurderingslov/i;

export function asksBeyondTheUploads(message: string): boolean {
  return BEYOND_THE_UPLOADS.test(message);
}

const THESE_SOURCES = new RegExp(`\\b(?:disse|de)\\s+(${COUNT_WORD_RE})\\s+(?:kilder|filer|dokumenter|bilag)\\b`, "i");

function pointedUploadCount(message: string): number | null {
  return latestUploadCount(message) ?? parseCount(message.match(THESE_SOURCES)?.[1] || "");
}

// Spørgsmålet holder udpegede kilder op mod sagen. Svaret skal bruge de øvrige kilder.
export function uploadsHeldAgainstTheCase(message: string, names: string[]): string[] {
  if (!asksBeyondTheUploads(message) || !/(?:kilde|filer?|dokument|bilag)/i.test(message)) return [];
  const clean = names.map((name) => name.trim()).filter(Boolean);
  const count = pointedUploadCount(message);
  if (count) return newestUploadNames(clean, count);
  return filesNamedInQuestion(message, clean);
}

export function localUploadScope(message: string, names: string[]): LocalUploadScope | null {
  const clean = names.map((name) => name.trim()).filter(Boolean);
  const portrait = aboutTheNewSource(message, clean);
  if (portrait.length) return { names: portrait, folders: false, overview: true, whole: true };
  if (asksBeyondTheUploads(message)) return null;
  const latest = latestUploadCount(message);
  const about = asksAboutUploads(message);
  if (!about && !(latest && /(?:kilde|dokument|fil|upload|bilag)/i.test(message))) return null;
  const picked = latest ? newestUploadNames(clean, latest) : filesNamedInQuestion(message, clean);
  return {
    names: picked.length > 0 && picked.length < clean.length ? picked : null,
    folders: false,
    overview: true,
  };
}

const ABOUT_THE_TEXT = /(?:omhandler|handler om|\bhandler\b|hvad siger|beskriv|gennemg|overblik|indhold|relat|opsummer|resum|fortæl|forklar)/i;
const UPLOADED = /(?:upl[oa]+d\w*|lagt op|l[æa]gge op|kildeupload)/i;

// Navnet på det, der er lagt op. Et spørgsmål om teksten i kilden er ikke med.
export function asksForUploadedFiles(message: string): boolean {
  const text = message.replace(/\s+/g, " ").trim();
  if (!text || text.length > 500 || ABOUT_THE_TEXT.test(text)) return false;
  const namesAFile = /(?:hvilke[nt]?|hvilken)\s+(?:(?:\d{1,2}|en|et|to|tre|fire|fem|seks|syv|otte|ni|ti|seneste|nyeste|sidste)\s+)?(?:dokument|fil|kilde|bilag)/i.test(text);
  const namesTheUpload = UPLOADED.test(text) && /\b(?:hvad|hvilket|hvilken|hvilke|hedder)\b/i.test(text);
  const namesTheLatest = /\b(?:det|den)\s+(?:nye|seneste|nyeste|sidste)\s+(?:dokument|fil|kilde|bilag)\b/i.test(text);
  return namesAFile || namesTheUpload || namesTheLatest;
}

function wantsTheNewestFile(text: string): boolean {
  if (/\bhvilke\b/i.test(text)) return false;
  if (/\b(?:hvilket|hvilken)\b/i.test(text)) return true;
  if (/\bhvad hedder\b/i.test(text)) return true;
  if (/\b(?:det|den)\s+(?:nye|seneste|nyeste|sidste)\b/i.test(text)) return true;
  return /\b(?:nu|lige|netop)\b/i.test(text);
}

// Kun de kilder, spørgsmålet skal læse. En opremsning læser ingen fil.
// «De to seneste» læser de to nyeste. Et spørgsmål uden det udsnit læser alle tilvalgte.
export function uploadFilesToRead<T extends { name: string }>(message: string, files: T[]): T[] {
  const names = files.map((file) => file.name.trim()).filter(Boolean);
  if (uploadListAnswer(message, names)) return [];
  const known = localUploadScope(message, names);
  if (!known?.names?.length) return files;
  const wanted = new Set(known.names);
  return files.filter((file) => wanted.has(file.name));
}

export function uploadListAnswer(message: string, names: string[]): string | null {
  if (!asksForUploadedFiles(message)) return null;
  const text = message.replace(/\s+/g, " ").trim();
  const files = names.map((name) => name.trim()).filter(Boolean).slice(0, 24);
  const oneNow = wantsTheNewestFile(text);
  const newest = /senest|nyest|sidste/i.test(text) || oneNow;
  const count = requestedCount(text) ?? (oneNow ? 1 : null);
  if (files.length === 0) return "Der er ingen kilder i kildeupload.";
  if (count && files.length < count) {
    if (files.length === 1) return `Der er kun én kilde i kildeupload: ${files[0]}.`;
    return `Der er kun ${files.length} kilder i kildeupload: ${joinNames(files)}.`;
  }
  const picked = !count ? files : newest ? files.slice(-count) : files.slice(0, count);
  const shown = newest ? [...picked].reverse() : picked;
  if (shown.length === 1) {
    if (/\b(?:nu|lige|netop)\b/i.test(text)) return `Du har lagt ${shown[0]} op i kildeupload.`;
    return newest ? `Den seneste kilde i kildeupload er ${shown[0]}.` : `Kilden i kildeupload er ${shown[0]}.`;
  }
  if (newest && count) return `De ${countWord(shown.length)} seneste kilder i kildeupload er ${joinNames(shown)}.`;
  return `Kilderne i kildeupload er ${joinNames(shown)}.`;
}
