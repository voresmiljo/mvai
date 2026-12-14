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
