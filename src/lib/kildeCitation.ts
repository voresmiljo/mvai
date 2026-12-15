export function kildeKey(source: { title?: string; pdfFileName?: string }): string {
  return (source.pdfFileName || source.title || "").trim().toLowerCase();
}

export function kildeNumbers(sources: { title?: string; pdfFileName?: string }[]): number[] {
  const order: string[] = [];
  return sources.map((source) => {
    const key = kildeKey(source);
    let at = order.indexOf(key);
    if (at < 0) {
      order.push(key);
      at = order.length - 1;
    }
    return at + 1;
  });
}

const CHUNK = 1600;

export function chunkPlace(source: { id?: string; lawSection?: string; citation?: string }): string {
  const section = (source.lawSection || "").trim();
  if (/^gemt output$/i.test(section)) return "Gemt output i sagen.";
  const fromId = (source.id || "").match(/-(\d+|x)-(\d+)$/);
  const part = fromId ? Number(fromId[2]) : 0;
  const pageFromSection = section.match(/^s\.\s*(\d+)$/i);
  const pageFromCitation = (source.citation || "").match(/\bs\.\s*(\d+)\b/i);
  const page = pageFromSection?.[1] || (fromId && fromId[1] !== "x" ? fromId[1] : "") || pageFromCitation?.[1] || "";
  if (page) {
    return part > 0 ? `Side ${page}, længere nede på siden.` : `Side ${page}.`;
  }
  if (section && !/uden sidetal/i.test(section)) return `${section}.`;
  if (part > 0) {
    const from = (part * CHUNK).toLocaleString("da-DK");
    return `Ikke sidetal. Teksten herunder begynder cirka ${from} tegn inde i filen. Søg efter de første ord i den hentede fil.`;
  }
  return "Ikke sidetal. Søg i den hentede fil efter de første ord i teksten herunder.";
}

// Samme kilde beholder samme nummer, også når den har flere uddrag.
export function kildeContext(sources: { title?: string; pdfFileName?: string; textSnippet?: string }[]): string {
  const numbers = kildeNumbers(sources);
  const groups: { n: number; title: string; excerpts: string[] }[] = [];
  sources.forEach((source, index) => {
    const n = numbers[index] || index + 1;
    let group = groups.find((item) => item.n === n);
    if (!group) {
      group = { n, title: (source.pdfFileName || source.title || "").trim(), excerpts: [] };
      groups.push(group);
    }
    const excerpt = (source.textSnippet || "").trim().slice(0, 1800);
    if (excerpt) group.excerpts.push(excerpt);
  });
  return groups
    .map((group) => `[${group.n}] ${group.title}\n${group.excerpts.map((text) => `"${text}"`).join("\n\n")}`)
    .join("\n\n");
}

const BORROWED_MARK = /\[\d{1,2}\]|\(\s*\d{1,2}\s*\)/g;
const SENTENCE_NUMBER = /(?<!§\s*)(?<!nr\.\s*)(?<!stk\.\s*)(?<!s\.\s*)(?<!side\s*)(?<![\d.])\d{1,2}\.(?=\s+[A-ZÆØÅ])/g;

// Tal, modellen selv har sat på sætningerne, er ikke kildehenvisninger.
export function stripBorrowedNumbers(line: string): string {
  return line
    .replace(BORROWED_MARK, "")
    .replace(SENTENCE_NUMBER, ".")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+\./g, ".")
    .replace(/[ \t]+$/g, "");
}

export function citeChunkLists(text: string, sourceCount: number): string {
  if (sourceCount < 1) return text;
  return text.replace(/\((\d{1,2}(?:\s*,\s*(?:og\s+)?\d{1,2})+)\)/g, (full, inner: string) => {
    const nums = [...inner.matchAll(/\d{1,2}/g)].map((match) => Number(match[0]));
    if (nums.length < 2 || nums.some((n) => n < 1 || n > sourceCount)) return full;
    return nums.map((n) => `[${n}]`).join("");
  });
}
