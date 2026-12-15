type GuardableSource = {
  title?: string;
  citation?: string;
  lawSection?: string;
  textSnippet?: string;
  sourceType?: string;
};

const INSUFFICIENT =
  "Det foreliggende kildegrundlag i MVAI indeholder ikke tilstrækkelige oplysninger til at besvare dette spørgsmål med den fornødne juridiske sikkerhed.";

const FAMILIES: { detect: RegExp; support: RegExp }[] = [
  {
    detect: /habitatdirektiv|habitatbekendtg|bilag iv|yngle- og raste|artikel 12|artikel 16/,
    support: /habitatdirektiv|habitatbekendtg|bilag iv|yngle- og raste|artikel 12|artikel 16/,
  },
  {
    detect: /officialprincip/,
    support: /officialprincip/,
  },
];

function fold(value: string): string {
  return value
    .toLowerCase()
    .replace(/æ/g, "ae")
    .replace(/ø/g, "oe")
    .replace(/å/g, "aa")
    .replace(/\s+/g, " ")
    .trim();
}

function sourceBlob(source: GuardableSource): string {
  return fold(`${source.title || ""} ${source.citation || ""} ${source.lawSection || ""} ${source.textSnippet || ""}`);
}

function familiesIn(text: string): { detect: RegExp; support: RegExp }[] {
  const folded = fold(text);
  return FAMILIES.filter((family) => family.detect.test(folded));
}

function supports(blob: string, families: { support: RegExp }[]): boolean {
  return families.every((family) => family.support.test(blob));
}

function citationNumbers(sentence: string): number[] {
  return [...sentence.matchAll(/\[(\d{1,2})\]/g)].map((match) => Number(match[1]));
}

function stripCitations(sentence: string): string {
  return sentence
    .replace(/\s*\[\d{1,2}\]/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+([.!?])/g, "$1")
    .trim();
}

function withCitations(sentence: string, numbers: number[]): string {
  const bare = stripCitations(sentence);
  if (!bare) return "";
  if (!numbers.length) return bare;
  const marks = numbers.map((number) => `[${number}]`).join("");
  if (/[.!?]$/.test(bare)) return `${bare.slice(0, -1)} ${marks}${bare.slice(-1)}`;
  return `${bare} ${marks}`;
}

function isInsufficiency(sentence: string): boolean {
  return fold(sentence).includes("kildegrundlag i mvai");
}

const GLUE = new Set(
  [
    "vurdering",
    "vurderingen",
    "vurderede",
    "vurderet",
    "konklusion",
    "konklusionen",
    "spørgsmålet",
    "spørgsmål",
    "sagsakterne",
    "sagsakten",
    "kildeupload",
    "kildegrundlaget",
    "henvisningen",
    "dokumentet",
    "rapporten",
    "feltrapporten",
    "kommunen",
    "kommunens",
    "herunder",
    "området",
    "derfor",
    "således",
    "imidlertid",
    "desuden",
    "endvidere",
    "allerede",
    "umiddelbart",
    "eksempelvis",
    "forbindelse",
    "besvarelsen",
    "temamappen",
    "temamapperne",
    "uddraget",
    "afsnittet",
  ].map((word) => fold(word))
);

function wordsOf(folded: string, min: number): string[] {
  return folded.split(/[^\p{L}\p{N}]+/u).filter((token) => token.length >= min);
}

function sameWord(left: string, right: string): boolean {
  if (left === right) return true;
  const shorter = left.length <= right.length ? left : right;
  const longer = shorter === left ? right : left;
  return shorter.length >= 6 && longer.startsWith(shorter);
}

function concreteWords(folded: string): string[] {
  return wordsOf(folded, 8).filter((token) => !GLUE.has(token));
}

function referencesOf(folded: string): string[] {
  const refs: string[] = [];
  for (const match of folded.matchAll(/§\s*(\d+[a-z]?)|paragraf\s*(\d+[a-z]?)/g)) refs.push(`§${match[1] || match[2]}`);
  for (const match of folded.matchAll(/artikel\s*(\d+)/g)) refs.push(`artikel${match[1]}`);
  for (const match of folded.matchAll(/bilag\s*(iv|\d+)/g)) refs.push(`bilag${match[1]}`);
  for (const match of folded.matchAll(/\b(?:19|20)\d{2}\b/g)) refs.push(match[0]);
  return refs;
}

function referenceInBlob(ref: string, blob: string): boolean {
  if (/^\d{4}$/.test(ref)) return blob.includes(ref);
  if (ref.startsWith("artikel")) return new RegExp(`artikel\\s*${ref.slice("artikel".length)}\\b`).test(blob);
  if (ref.startsWith("bilag")) return new RegExp(`bilag\\s*${ref.slice("bilag".length)}\\b`).test(blob);
  return new RegExp(`(?:§|paragraf)\\s*${ref.slice(1)}\\b`).test(blob);
}

function excerptSupports(sentence: string, blob: string): boolean {
  const folded = fold(stripCitations(sentence));
  const words = concreteWords(folded);
  const refs = referencesOf(folded);
  if (!words.length && !refs.length) return true;
  if (refs.some((ref) => !referenceInBlob(ref, blob))) return false;
  if (!words.length) return true;
  const blobWords = wordsOf(blob, 4);
  const hits = words.filter((word) => blobWords.some((item) => sameWord(word, item))).length;
  return hits >= Math.ceil(words.length / 2);
}

function groundCitations(sentence: string, blobs: string[]): string {
  const numbers = [...new Set(citationNumbers(sentence))];
  if (!numbers.length) return sentence;
  const supported = numbers.filter(
    (number) => number >= 1 && number <= blobs.length && excerptSupports(sentence, blobs[number - 1])
  );
  if (supported.length) return withCitations(sentence, supported);
  const folded = fold(stripCitations(sentence));
  if (concreteWords(folded).length || referencesOf(folded).length) return "";
  return stripCitations(sentence);
}

function rewriteSentence(sentence: string, blobs: string[]): string {
  const trimmed = sentence.trim();
  if (!trimmed || isInsufficiency(trimmed)) return trimmed;
  const families = familiesIn(trimmed);
  if (!families.length) return groundCitations(trimmed, blobs);

  const numbers = citationNumbers(trimmed).filter((number) => number >= 1 && number <= blobs.length);
  const valid = numbers.filter((number) => supports(blobs[number - 1], families));
  if (valid.length) return groundCitations(withCitations(trimmed, valid), blobs);

  const supporters = blobs
    .map((blob, index) => (supports(blob, families) ? index + 1 : 0))
    .filter((number) => number > 0);
  if (supporters.length === 1) return groundCitations(withCitations(trimmed, supporters), blobs);
  if (supporters.length > 1) return stripCitations(trimmed);
  return "";
}

export function guardCitations(text: string, sources: GuardableSource[]): string {
  const blobs = sources.map(sourceBlob);
  const rewritten = text
    .split(/(\n)/)
    .map((piece) => {
      if (piece === "\n" || !piece.trim()) return piece;
      const kept = piece
        .split(/(?<=(?:[a-zæøå]|])[.!?])\s+(?=[A-ZÆØÅ])/i)
        .map((sentence) => rewriteSentence(sentence, blobs))
        .filter((sentence) => sentence.trim().length > 0);
      return kept.join(" ");
    })
    .join("")
    .replace(/^[ \t]*\d+\.[ \t]*$/gm, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (!/[a-zæøå]/i.test(rewritten)) return INSUFFICIENT;
  return rewritten;
}

function titleStem(title: string): string {
  return title.trim().toLowerCase().replace(/\.(pdf|docx|doc|odt|txt|rtf)$/i, "");
}

const TRAILING_SOURCE_NUMBER = /(?<!§\s*)(?<!nr\.\s*)(?<!stk\.\s*)(?<!s\.\s*)(?<!side\s)(?<=\s)(\d{1,2})\.?(?=\s*$)/i;

export function markFileCitations(text: string, sources: GuardableSource[]): string {
  const titles: { keys: string[]; number: number }[] = [];
  const seen = new Set<string>();
  sources.forEach((source, index) => {
    if (source.sourceType !== "sagsakt") return;
    const title = (source.title || "").trim();
    if (title.length < 4) return;
    const stem = titleStem(title);
    if (seen.has(stem)) return;
    seen.add(stem);
    titles.push({ keys: [title.toLowerCase(), stem], number: index + 1 });
  });
  if (!titles.length) return text;

  const mentioned = (line: string) => {
    const plain = line.toLowerCase();
    return titles.find((item) => item.keys.some((key) => key.length >= 4 && plain.includes(key)));
  };

  let current: number | null = null;
  return text
    .split("\n")
    .map((line) => {
      const plain = line.trim().toLowerCase().replace(/^[#*_]+|[#*_]+$/g, "").trim();
      const heading = titles.find((item) => item.keys.includes(plain));
      if (heading) {
        current = heading.number;
        return line;
      }
      if (!line.trim() || /\[\d{1,2}\]/.test(line)) return line;
      const named = mentioned(line);
      const owner = named?.number ?? current;
      if (owner == null) return line;
      const linked = line.replace(TRAILING_SOURCE_NUMBER, (full) => `[${owner}]${full.endsWith(".") ? "." : ""}`);
      if (linked !== line) return linked;
      const stamped = line.replace(/([.!?])(?=\s+[A-ZÆØÅ]|\s*$)/g, ` [${owner}]$1`);
      return stamped === line ? `${line} [${owner}]` : stamped;
    })
    .join("\n");
}
