type RankableSource = {
  title?: string;
  citation?: string;
  lawSection?: string;
  pdfFileName?: string;
  sourceType?: string;
};

export function legalSourceRank(source: RankableSource): number {
  const type = (source.sourceType || "").toLowerCase();
  const text = `${source.title || ""} ${source.citation || ""} ${source.lawSection || ""} ${source.pdfFileName || ""}`.toLowerCase();
  if (type === "naevnskendelse" || /klagenævn|mfkn|pkn|nævnsafgørelse|naevnsafgoerelse/.test(text)) return 4;
  if (type === "eu_dom") return 4;
  if (type === "lov" || type === "bekendtgoerelse" || /\blbk\b|lovbekendtgørelse|bekendtgørelse|\bbek nr\b/.test(text)) return 0;
  if (type === "vejledning" || /vejledning/.test(text)) return 1;
  if (/direktiv/.test(text)) return 2;
  if (/håndbog|haandbog|forvaltningsplan|styrelsesnotat|\bnotat\b|udtalelse/.test(text)) return 3;
  return 5;
}

const AREAS: { question: RegExp; source: RegExp }[] = [
  { question: /raastof/, source: /raastof/ },
  { question: /lokalplan|kommuneplan|landzone|planlov/, source: /lokalplan|kommuneplan|landzone|planlov/ },
  { question: /miljoevurder|\bvvm\b/, source: /miljoevurder|\bvvm\b/ },
];

function foldName(value: string): string {
  return value
    .toLowerCase()
    .replace(/æ/g, "ae")
    .replace(/ø/g, "oe")
    .replace(/å/g, "aa");
}

function askedAreas(question: string): RegExp[] {
  const folded = foldName(question);
  return AREAS.filter((area) => area.question.test(folded)).map((area) => area.source);
}

function isGrundmappe(theme: string | null | undefined): boolean {
  return theme === null || theme === "" || theme === "grund";
}

function namesArea(source: RankableSource, areas: RegExp[]): boolean {
  const name = foldName(`${source.title || ""} ${source.citation || ""}`);
  return areas.some((area) => area.test(name));
}

export function rankLegalSources<T extends RankableSource>(sources: T[], keep = 5): T[] {
  return sources
    .map((source, index) => ({ source, index, rank: legalSourceRank(source) }))
    .sort((left, right) => left.rank - right.rank || left.index - right.index)
    .slice(0, keep)
    .map((item) => item.source);
}

export function orderLegalSources<T extends RankableSource & { theme?: string | null }>(
  question: string,
  sources: T[],
  keep = 5
): T[] {
  const areas = askedAreas(question);
  const tagged = sources.map((source, index) => ({ source, index, rank: legalSourceRank(source) }));
  const byRank = (left: (typeof tagged)[number], right: (typeof tagged)[number]) =>
    left.rank - right.rank || left.index - right.index;
  if (!areas.length) return tagged.sort(byRank).slice(0, keep).map((item) => item.source);

  const matched = new Set(tagged.filter((item) => isGrundmappe(item.source.theme) && namesArea(item.source, areas)));
  const front = tagged.filter((item) => matched.has(item)).sort(byRank);
  const rest = tagged.filter((item) => !matched.has(item)).sort(byRank);
  return [...front, ...rest].slice(0, keep).map((item) => item.source);
}

export function partitionLegalSources<T extends RankableSource & { theme?: string | null }>(
  question: string,
  sources: T[],
  keep = 5
): { kept: T[]; omitted: T[] } {
  const ordered = orderLegalSources(question, sources, sources.length);
  return { kept: ordered.slice(0, keep), omitted: ordered.slice(keep) };
}
