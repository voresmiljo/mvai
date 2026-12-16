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

const BORROWED_MARK = /\[\d{1,2}\]|\(\s*\d{1,2}\s*\)/g;
const SENTENCE_NUMBER = /(?<!§\s*)(?<!nr\.\s*)(?<!stk\.\s*)(?<!s\.\s*)(?<!side\s*)(?<![\d.])\d{1,2}\.(?=\s+[A-ZÆØÅ])(?![^.]*\.(?:pdf|docx|doc|odt|txt|rtf)\b)/gi;
const TRAILING_NUMBER = /(?<!§\s*)(?<!nr\.\s*)(?<!stk\.\s*)(?<!s\.\s*)(?<!side\s*)\s+\d{1,2}\.?\s*$/;

function stripBorrowedNumbers(line: string): string {
  const list = line.match(/^(\d+\.\s+|[*-]\s+)([\s\S]*)$/);
  const body = list ? list[2] : line;
  const cleaned = body
    .replace(BORROWED_MARK, "")
    .replace(SENTENCE_NUMBER, ".")
    .replace(TRAILING_NUMBER, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+\./g, ".")
    .replace(/[ \t]+$/g, "");
  return list ? `${list[1]}${cleaned.trim()}` : cleaned;
}

function words(value: string): Set<string> {
  return new Set(fold(value).split(/[^a-z0-9]+/).filter((word) => word.length > 3));
}

function overlap(sentence: string, chunk: string): number {
  const left = words(sentence);
  if (left.size < 3) return 0;
  const right = words(chunk);
  let hit = 0;
  for (const word of left) if (right.has(word)) hit += 1;
  return hit >= 2 ? hit / left.size : 0;
}

type FileChunk = { index: number; title: string; stem: string; text: string };

function fileChunks(sources: GuardableSource[]): FileChunk[] {
  return sources.flatMap((source, index) => {
    if (source.sourceType !== "sagsakt") return [];
    const title = (source.title || "").trim();
    if (title.length < 4) return [];
    return [{ index: index + 1, title, stem: titleStem(title), text: source.textSnippet || "" }];
  });
}

function headingOf(line: string, uploads: FileChunk[]): { title: string; rest: string; chunks: FileChunk[] } | null {
  const trimmed = line.trim().replace(/^#{1,3}\s+/, "").replace(/^[*_]+|[*_]+$/g, "").trim();
  const plain = trimmed.toLowerCase();
  let found: FileChunk | null = null;
  for (const item of uploads) {
    const title = item.title.toLowerCase();
    const matches = plain === title || plain === item.stem || plain.startsWith(`${title} `) || plain.startsWith(`${item.stem} `);
    if (matches && (!found || item.title.length > found.title.length)) found = item;
  }
  if (!found) return null;
  const chunks = uploads.filter((item) => item.stem === found.stem);
  const titled = plain.startsWith(found.title.toLowerCase());
  const head = titled ? found.title : found.stem;
  const rest = plain === found.title.toLowerCase() || plain === found.stem ? "" : trimmed.slice(head.length).trim();
  return { title: found.title, rest, chunks };
}

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+(?=[A-ZÆØÅ])/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

function withMark(text: string, index: number): string {
  const trimmed = text.trim();
  if (!trimmed) return trimmed;
  if (new RegExp(`\\[${index}\\]\\s*$`).test(trimmed)) return trimmed;
  return `${trimmed} [${index}]`;
}

function markdownTitle(line: string): string | null {
  const match = line.trim().match(/^#{1,3}\s+(.+)$/);
  return match ? match[1].trim() : null;
}

function finishedSentence(text: string): boolean {
  const bare = text.replace(/\[\d{1,2}\]/g, "").trim();
  return /[.!?]$/.test(bare);
}

function citeLine(line: string, chunks: FileChunk[], force: boolean): string {
  const usable = chunks.filter((chunk) => chunk.text.trim());
  if (!usable.length) return line;
  let best: { index: number; score: number } | null = null;
  for (const chunk of usable) {
    const score = overlap(line, chunk.text);
    if (score >= 0.12 && (!best || score > best.score)) best = { index: chunk.index, score };
  }
  const index = best?.index ?? (force ? usable[0].index : null);
  return index == null ? line : withMark(line, index);
}

function citeProse(cleaned: string, chunks: FileChunk[], force: boolean): string {
  const usable = chunks.filter((chunk) => chunk.text.trim());
  if (!usable.length) return cleaned;
  const sentences = splitSentences(cleaned);
  const picks = sentences.map((sentence) => {
    let best: { index: number; score: number } | null = null;
    for (const chunk of usable) {
      const score = overlap(sentence, chunk.text);
      if (score >= 0.12 && (!best || score > best.score)) best = { index: chunk.index, score };
    }
    return best?.index ?? null;
  });
  const used = [...new Set(picks.filter((index): index is number => index != null))];
  if (used.length === 0) return force ? withMark(cleaned, usable[0].index) : cleaned;
  if (used.length === 1) return withMark(cleaned, used[0]);

  const runs: { text: string; index: number | null }[] = [];
  sentences.forEach((sentence, position) => {
    const index = picks[position];
    const last = runs[runs.length - 1];
    if (last && last.index === index) last.text += ` ${sentence}`;
    else runs.push({ text: sentence, index });
  });
  for (let position = 0; position < runs.length; position += 1) {
    if (runs[position].index != null) continue;
    runs[position].index = runs[position - 1]?.index ?? runs[position + 1]?.index ?? used[0];
  }
  const merged: { text: string; index: number }[] = [];
  for (const run of runs) {
    const index = run.index ?? used[0];
    const last = merged[merged.length - 1];
    if (last && last.index === index) last.text += ` ${run.text}`;
    else merged.push({ text: run.text, index });
  }
  return merged.map((run) => withMark(run.text, run.index)).join(" ");
}

function citeSection(body: string, chunks: FileChunk[], force = true): string {
  const blocks: string[] = [];
  let prose: string[] = [];
  const flushProse = () => {
    const text = prose.join(" ").replace(/[ \t]{2,}/g, " ").trim();
    prose = [];
    if (text) blocks.push(citeProse(text, chunks, force));
  };
  for (const raw of body.split("\n")) {
    const line = raw.trim();
    if (!line) {
      flushProse();
      continue;
    }
    if (/^\d+\.\s+\S/.test(line) || /^[*-]\s+\S/.test(line)) {
      flushProse();
      blocks.push(citeLine(stripBorrowedNumbers(line), chunks, force));
      continue;
    }
    prose.push(stripBorrowedNumbers(line));
  }
  flushProse();
  return blocks.filter((part) => part.trim()).join("\n");
}

function collapseSameChunk(text: string): string {
  const paragraphs = text.split(/\n{2,}/);
  return paragraphs
    .map((paragraph) => {
      const marks = [...paragraph.matchAll(/\[(\d{1,2})\]/g)].map((match) => Number(match[1]));
      const used = [...new Set(marks)];
      if (!used.length) return paragraph;
      if (used.length === 1) {
        const bare = stripBorrowedNumbers(paragraph).trim();
        return withMark(bare, used[0]);
      }
      const sentences = splitSentences(paragraph);
      const runs: { text: string; index: number | null }[] = [];
      for (const sentence of sentences) {
        const found = sentence.match(/\[(\d{1,2})\]/);
        const index = found ? Number(found[1]) : null;
        const last = runs[runs.length - 1];
        const bare = stripBorrowedNumbers(sentence).trim();
        if (last && last.index === index) last.text += ` ${bare}`;
        else runs.push({ text: bare, index });
      }
      for (let position = 0; position < runs.length; position += 1) {
        if (runs[position].index != null) continue;
        runs[position].index = runs[position - 1]?.index ?? runs[position + 1]?.index ?? null;
      }
      return runs
        .filter((run) => run.text.trim())
        .map((run) => (run.index == null ? run.text.trim() : withMark(run.text, run.index)))
        .join(" ");
    })
    .join("\n\n");
}

export function markFileCitations(text: string, sources: GuardableSource[]): string {
  const uploads = fileChunks(sources);
  if (!uploads.length) return collapseSameChunk(text);

  const lines = text.split("\n");
  const out: string[] = [];
  let buffer: string[] = [];
  let current: FileChunk[] | null = null;
  const flush = () => {
    if (!buffer.length) return;
    const body = buffer.join("\n");
    out.push(current ? citeSection(body, current) : citeSection(body, uploads, false));
    buffer = [];
  };

  const fileHeading = (part: string) => {
    const title = markdownTitle(part);
    if (!title) return false;
    const plain = title.toLowerCase();
    return uploads.some((item) => plain === item.title.toLowerCase() || plain === item.stem);
  };

  for (const line of lines) {
    const heading = headingOf(line, uploads);
    if (heading) {
      flush();
      current = heading.chunks;
      out.push(`### ${heading.title}`);
      buffer = heading.rest ? [heading.rest] : [];
      continue;
    }
    if (markdownTitle(line)) {
      flush();
      current = null;
      out.push(line.trim());
      buffer = [];
      continue;
    }
    buffer.push(line);
  }
  flush();
  const parts = out.filter((part) => part.trim());
  if (parts.length && markdownTitle(parts[parts.length - 1]) && !fileHeading(parts[parts.length - 1])) parts.pop();
  const tail = parts[parts.length - 1] || "";
  const tailIsList = /^\s*(?:\d+\.|[*-])\s+\S/m.test(tail);
  if (
    parts.length >= 2 &&
    markdownTitle(parts[parts.length - 2]) &&
    !fileHeading(parts[parts.length - 2]) &&
    !finishedSentence(tail) &&
    !tailIsList
  ) {
    parts.splice(parts.length - 2, 2);
  }
  return parts.join("\n\n");
}
