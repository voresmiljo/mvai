import { NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { caseActSources, type CaseUploadFile } from "@/lib/caseUploadIndex";
import { modelDialogue } from "@/lib/chatTurns";
import { guardCitations, markFileCitations } from "@/lib/citationGuard";
import { citeChunkLists, excerptForModel, kildeContext } from "@/lib/kildeCitation";
import type { DocumentPage } from "@/lib/documentText";
import { gaveUp, LATE_ANSWER, MODEL_WAIT_MS } from "@/lib/functionDuration";
import { archiveAnswer, waitsForUser, withSearchCoverage } from "@/lib/sourceInquiry";
import { localUploadScope, uploadListAnswer } from "@/lib/uploadList";
import { asksToCreateOutput, resumeText } from "@/lib/outputSave";
import { THEME_FOLDERS } from "@/lib/themeFolders";
import { searchSupabaseLegalSources } from "@/lib/vectorSearch";

export const maxDuration = 300;

export function renumberCitations<T>(text: string, sources: T[]): { text: string; sources: T[] } {
  const order: number[] = [];
  const seen = new Set<number>();
  for (const match of text.matchAll(/\[(\d{1,2})\]/g)) {
    const n = Number(match[1]);
    if (n < 1 || n > sources.length || seen.has(n)) continue;
    seen.add(n);
    order.push(n);
  }
  if (order.length === 0) return { text, sources };

  const map = new Map(order.map((n, index) => [n, index + 1]));
  const cited = order.map((n) => sources[n - 1]);
  const rest = sources.filter((_, index) => !seen.has(index + 1));
  const nextText = text.replace(/\[(\d{1,2})\]/g, (full, digits: string) => {
    const mapped = map.get(Number(digits));
    return mapped ? `[${mapped}]` : full;
  });
  return { text: nextText, sources: [...cited, ...rest] };
}

const CLOSING_FLUFF =
  /^(?:hvis der er (?:noget )?andet\b|sig (?:endelig |gerne )?til(?:,\s*|\s+)hvis\b|håber (?:det|dette)\b|jeg håber\b|lad mig vide\b|du er velkommen\b|spørg (?:endelig|bare|gerne)\b|bare sig til\b|er der (?:ellers )?andet\b|ræk (?:endelig )?ud\b|jeg står klar\b)/i;

const MONTH =
  /^(?:januar|februar|marts|april|maj|juni|juli|august|september|oktober|november|december)\b/i;

export function shapeReply(text: string): string {
  return dropClosingFluff(explicitListNumbers(text));
}

function explicitListNumbers(text: string): string {
  const lines = text.split("\n");
  const stack: { indent: number; next: number }[] = [];
  return lines
    .map((line) => {
      const match = line.match(/^(\s*)(\d+)([.)])(\s+)(.*)$/);
      if (!match) {
        if (line.trim() && !/^\s{2,}\S/.test(line)) stack.length = 0;
        return line;
      }
      if (MONTH.test(match[5])) return line;
      const indent = match[1].length;
      while (stack.length && stack[stack.length - 1].indent > indent) stack.pop();
      let frame = stack[stack.length - 1];
      if (!frame || frame.indent !== indent) {
        frame = { indent, next: 0 };
        stack.push(frame);
      }
      frame.next += 1;
      return `${match[1]}${frame.next}${match[3]}${match[4]}${match[5]}`;
    })
    .join("\n");
}

function dropClosingFluff(text: string): string {
  const parts = text.trim().split(/\n{2,}/);
  while (parts.length) {
    const sentences = parts[parts.length - 1].split(/(?<=[.!?])\s+/);
    let removed = false;
    while (sentences.length) {
      const last = sentences[sentences.length - 1].trim();
      if (!last || last.length > 180 || !CLOSING_FLUFF.test(last)) break;
      sentences.pop();
      removed = true;
    }
    const kept = sentences.join(" ").trim();
    if (!removed) break;
    if (kept) {
      parts[parts.length - 1] = kept;
      break;
    }
    parts.pop();
  }
  return parts.join("\n\n").trim();
}

export function colleagueReply(message: string, text: string): string {
  const pastedQuestion = /\bskriver\b|\bspørger\b|e-mail|korrespondance/i.test(message);
  if (!pastedQuestion) return text;
  return text.replace(/^\s*Det er en præcis forvaltningsretlig vejledning, du har givet\.?\s*/i, "").trim();
}

interface RequestBody {
  message: string;
  scope: "projekt" | "plan";
  themes: string[];
  caseTitle?: string;
  caseNumber?: string;
  caseId?: string;
  primaryFile?: unknown;
  supplementaryFiles?: unknown;
  history?: Array<{ sender: "user" | "ai"; text: string }>;
  output?: Array<{ id?: string; title?: string; content?: string; date?: string }>;
  uploads?: unknown;
  search?: { folders?: boolean; overview?: boolean };
}

function uploadPages(value: unknown): DocumentPage[] {
  if (!Array.isArray(value)) return [];
  const pages: DocumentPage[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const row = item as { page?: unknown; text?: unknown };
    const raw = typeof row.text === "string" ? row.text.replace(/\u0000/g, "").trim() : "";
    if (!raw) continue;
    const page =
      typeof row.page === "number" && Number.isInteger(row.page) && row.page > 0 && row.page < 5000
        ? row.page
        : null;
    for (let start = 0; start < raw.length; start += 8000) {
      pages.push({ page, text: raw.slice(start, start + 8000) });
    }
  }
  return pages;
}

function uploadedDocument(value: unknown): { id: string; name: string; text: string; pages: DocumentPage[] } | null {
  if (typeof value === "string" && value.trim()) {
    return { id: "", name: value.trim().slice(0, 180), text: "", pages: [] };
  }
  if (!value || typeof value !== "object") return null;
  const row = value as { id?: unknown; name?: unknown; text?: unknown; pages?: unknown };
  if (typeof row.name !== "string" || !row.name.trim()) return null;
  const text = typeof row.text === "string" ? row.text.replace(/\u0000/g, "").trim().slice(0, 24000) : "";
  const pages = uploadPages(row.pages);
  return {
    id: typeof row.id === "string" ? row.id.trim().slice(0, 80) : "",
    name: row.name.trim().slice(0, 180),
    text,
    pages: pages.length ? pages : text ? [{ page: null, text }] : [],
  };
}

const WAIT_REPLY = "Modtaget. Jeg venter, til du stiller spørgsmålet.";

function decidedSearch(value: unknown): { folders: boolean; overview: boolean; whole: boolean } {
  if (!value || typeof value !== "object") return { folders: true, overview: false, whole: false };
  const row = value as { folders?: unknown; overview?: unknown; whole?: unknown };
  const folders = row.folders === false ? false : true;
  const overview = row.overview === true && !folders;
  return { folders, overview, whole: row.whole === true && overview };
}

function presentReply(
  message: string,
  text: string,
  themes: string[],
  uploads: string[],
  searched: { folders: boolean; overview: boolean; whole?: boolean }
): string {
  const shaped = shapeReply(text);
  if (waitsForUser(message)) {
    const first = shaped.split(/\n\s*\n/)[0]?.trim() || "";
    if (/^Modtaget\b/i.test(first) && first.length < 400 && !/søgning|temamappe|kildegrundlag|bilag iv/i.test(first)) {
      return first;
    }
    return WAIT_REPLY;
  }
  if (asksToCreateOutput(message)) return resumeText(shaped);
  return withSearchCoverage(shaped, themes, uploads, message, searched);
}

export async function POST(req: Request) {
  try {
    const body: RequestBody = await req.json();
    const {
      message,
      scope,
      themes = [],
      caseTitle,
      caseNumber,
      caseId = "",
      primaryFile: primaryFileRaw,
      supplementaryFiles: supplementaryFilesRaw = [],
      history = [],
      output = [],
      uploads: uploadsRaw,
      search: searchRaw,
    } = body;

    if (!message || typeof message !== "string") {
      return NextResponse.json(
        { error: "Et gyldigt spørgsmål skal angives." },
        { status: 400 }
      );
    }

    const namedUploads = Array.isArray(uploadsRaw)
      ? uploadsRaw
          .filter((item): item is string => typeof item === "string")
          .map((name) => name.trim())
          .filter(Boolean)
          .slice(0, 24)
      : null;
    const earlyList = namedUploads ? uploadListAnswer(message, namedUploads) : null;
    if (earlyList) {
      return NextResponse.json({
        text: earlyList,
        sources: [],
        modelUsed: "",
        isLiveLLM: false,
      });
    }

    const directArchiveAnswer = await archiveAnswer(message);
    if (directArchiveAnswer) {
      return NextResponse.json({
        text: `${directArchiveAnswer}\n\nSøgning foretaget i: hele arkivet`,
        sources: [],
        modelUsed: "",
        isLiveLLM: false,
      });
    }

    const scopeName =
      scope === "plan"
        ? "Plan / program (miljøvurderingslovens afsnit II, §§ 8–14, bilag 3 og 4)"
        : "Konkret projekt (miljøvurderingslovens afsnit III, §§ 15–25, bilag 1, 2, 5, 6 og 7)";
    const scopeRules =
      scope === "plan"
        ? `5. LOVMÆSSIG AFGRÆNSNING:
Denne sag er en plan eller et program. Grundfæst analysen i miljøvurderingslovens afsnit II, §§ 8–14, og i bilag 3 og 4. Brug ikke afsnit III, §§ 15–25, medmindre spørgsmålet udtrykkeligt handler om et konkret projekt.
- § 8 og § 9: miljøvurderingspligten og pligten til enten at miljøvurdere eller vurdere, om planen kan få væsentlig indvirkning på miljøet.
- § 8, stk. 2, og § 10: screening, herunder mindre områder på lokalt plan og mindre ændringer. Afgørelsen inddrager kriterierne i bilag 3.
- § 11: afgrænsning af miljørapportens indhold.
- § 12 og bilag 4: miljørapporten. Overvågningen beskrives i § 12, stk. 4.
- § 13: vedtagelsen og den sammenfattende redegørelse. Høringen sker efter § 32.
- § 14: bemyndigelsen til nærmere regler om overvågning.
Brug kun plansprog, når spørgsmålet handler om sagen: miljørapport, afgrænsning og planens indvirkning på miljøet.
Ved et generelt spørgsmål skal du svare på reglen for planer og programmer. Nævn ikke sagens titel, sagsnummer eller et konkret projekt.`
        : `5. LOVMÆSSIG AFGRÆNSNING:
Denne sag er et konkret projekt. Grundfæst analysen i miljøvurderingslovens afsnit III, §§ 15–25, og i bilag 1, 2, 5, 6 og 7. Brug ikke afsnit II, §§ 8–14, medmindre spørgsmålet udtrykkeligt handler om en plan eller et program.
- § 15 og bilag 1: projekter, der ikke må påbegyndes, før myndigheden har meddelt tilladelse efter en miljøvurdering. § 15, stk. 1, nr. 2 og 3, omfatter også bilag 2-projekter, der skal miljøvurderes.
- § 16: et bilag 2-projekt må ikke påbegyndes, før myndigheden har meddelt, at det ikke antages at kunne få væsentlig indvirkning på miljøet.
- §§ 18 og 19 og bilag 5: bygherrens ansøgning.
- § 20 og bilag 7: miljøkonsekvensrapporten.
- § 21 og bilag 6: screeningsafgørelsen og dens begrundelse. § 22: fristen for afgørelsen. Offentliggørelsen sker efter § 36.
- § 23: afgrænsning af miljøkonsekvensrapportens indhold.
- § 24: gennemgang af miljøkonsekvensrapporten og den efterfølgende høring. Høringens indhold følger § 35.
- § 25: afgørelsen om tilladelse. Vilkårene står i § 27.
Brug kun projektsprog, når spørgsmålet handler om sagen: VVM-screening, miljøkonsekvensrapport, bygherre og projektafgørelse.
Ved et generelt spørgsmål skal du svare på reglen for konkrete projekter. Nævn ikke sagens titel, sagsnummer eller et konkret projekt.`;

    const anthropicApiKey = process.env.ANTHROPIC_API_KEY;
    const openaiApiKey = process.env.OPENAI_API_KEY;

    const primaryFile = uploadedDocument(primaryFileRaw);
    const supplementaryFiles = (Array.isArray(supplementaryFilesRaw) ? supplementaryFilesRaw : [])
      .map(uploadedDocument)
      .filter((item): item is NonNullable<ReturnType<typeof uploadedDocument>> => item !== null)
      .slice(0, 24);
    const uploadFiles: CaseUploadFile[] = [
      ...(primaryFile ? [{ id: primaryFile.id || primaryFile.name, name: primaryFile.name, pages: primaryFile.pages }] : []),
      ...supplementaryFiles.map((file) => ({ id: file.id || file.name, name: file.name, pages: file.pages })),
    ];
    const uploadNames = uploadFiles.map((file) => file.name);
    const listedNames = namedUploads ?? uploadNames;
    const known = localUploadScope(message, listedNames);
    const searched = known
      ? { folders: false as const, overview: true as const, whole: known.whole === true }
      : decidedSearch(searchRaw);
    const allowed = new Set(known?.names ?? []);
    const filesForAnswer = allowed.size ? uploadFiles.filter((file) => allowed.has(file.name)) : uploadFiles;
    const coverageNames = filesForAnswer.map((file) => file.name);
    const listed = uploadListAnswer(message, listedNames);
    if (listed) {
      return NextResponse.json({
        text: listed,
        sources: [],
        modelUsed: "",
        isLiveLLM: false,
      });
    }
    const uploadLabels = filesForAnswer.map((file, index) => (index === 0 && primaryFile && file.name === primaryFile.name ? `${file.name} (primær)` : file.name));
    const scopedNote = searched.folders
      ? "Alle tilvalgte kilder og mapper er søgt. Brug uddragene fra dem. En afkrydset kilde uden uddrag i listen herunder rammer ikke spørgsmålet og bruges ikke i svaret.\n"
      : "Spørgsmålet handler om de medsendte kilder. Andre kilder og mapperne er ikke søgt.\n";
    const fileContext = uploadLabels.length
      ? `${scopedNote}Afkrydsede kilder i kildeupload: ${uploadLabels.join(", ")}.\nUddragene står i kildelisten som KILDEUPLOAD med dokumentnavn og sidetal. Henvis med kildens nummer, ikke med et nummer pr. chunk. Når du nævner kilden, så skriv dens fulde filnavn. Skriv ikke en parentes med flere numre. Nævn et sidetal kun når afsnittet har et. Sig aldrig, at du ikke kan læse en afkrydset kilde i kildeupload. Hvis brugeren spørger, om du kan læse kilden, så svar ud fra uddragene: Ja, jeg kan se kilden [dokumentnavn] i kildeupload. Kald ikke dokumentet en miljørapport eller en miljøkonsekvensrapport, medmindre uddraget selv er det lovdefinerede dokument. Sagens titel er kun en overskrift.`
      : "Der er ikke afkrydset en kilde i kildeupload. Nævn ikke et manglende dokument, medmindre brugeren spørger til kilderne i kildeupload.";
    const priorTurns = modelDialogue(history);
    const dialogue = priorTurns
      .map((item) => `${item.sender === "user" ? "Bruger" : "MVAI"}: ${item.text}`)
      .join("\n");

    // Hent retskilder via semantisk vektorsøgning i Supabase.
    // En besked, der beder om at vente, er ikke et spørgsmål og søger ikke.
    const waiting = waitsForUser(message);
    const aboutSources = searched.overview;
    const wholeSource = searched.whole === true;
    const onlyLatestUploads = !searched.folders;
    const modelSignal = () => AbortSignal.any([req.signal, AbortSignal.timeout(MODEL_WAIT_MS)]);
    const foundSources = waiting || aboutSources || onlyLatestUploads
      ? { sources: [], omitted: [] }
      : await searchSupabaseLegalSources(message, scope, themes, req.signal);
    const retrievedSources = foundSources.sources.slice(0, 5);
    const omittedSources = foundSources.omitted.slice(0, 10).map((source) => ({
      title: source.title,
      citation: source.citation,
    }));
    if (req.signal.aborted) return new Response(null, { status: 499 });
    const uploadFound = waiting
      ? []
      : await caseActSources({
          question: message,
          caseId: typeof caseId === "string" ? caseId : "",
          files: filesForAnswer,
          overview: searched.overview,
          whole: searched.whole,
        });
    const uploadSources = searched.whole ? uploadFound : uploadFound.slice(0, 12);
    if (req.signal.aborted) return new Response(null, { status: 499 });
    const outputSlots = Math.max(0, 8 - retrievedSources.length);
    const savedOutput = waiting || aboutSources
      ? []
      : (Array.isArray(output) ? output : [])
      .filter((item) => item && typeof item.title === "string" && typeof item.content === "string" && item.content.trim())
      .slice(0, outputSlots)
      .map((item, index) => ({
        id: item.id || `output-${index}`,
        title: item.title!.trim(),
        citation: `Output: ${item.title!.trim()}`,
        lawSection: "Gemt output",
        date: item.date || "",
        textSnippet: item.content!.trim().slice(0, 8000),
        pdfUrl: "",
        pdfFileName: "",
        hasOriginal: false,
        relevanceScore: 100,
        sourceType: "",
      }));
    const citedMaterial = [...retrievedSources, ...uploadSources];
    const sources = [...savedOutput, ...citedMaterial];

    const sourceNumber = (item: (typeof sources)[number]) => sources.indexOf(item) + 1;
    const formatSource = (item: (typeof sources)[number]) => {
      const kind = item.citation.startsWith("Output:")
        ? "GEMT OUTPUT"
        : item.sourceType === "sagsakt"
          ? "KILDEUPLOAD"
          : "RETSKILDE";
      const excerpt = excerptForModel(item.textSnippet, item.lawSection || item.citation, 1800);
      return `[${sourceNumber(item)}] ${item.title}\nAfsnit: ${item.lawSection || "Ikke angivet"}\n${kind}\nHenvisning: ${item.citation}\nDato: ${item.date || "Ikke angivet"}\nUddrag:\n"${excerpt}"`;
    };

    const sourcesContext = waiting
      ? "Der er ikke søgt, fordi brugeren har bedt om at vente."
      : aboutSources && citedMaterial.length === 0
        ? "Der er ikke et læsbart uddrag fra kilderne i kildeupload."
        : aboutSources
          ? kildeContext(
              citedMaterial.map((item) => ({ ...item, textSnippet: item.textSnippet.slice(0, wholeSource ? 1600 : 700) }))
            )
          : citedMaterial.length > 0
            ? citedMaterial.map((item) => formatSource(item)).join("\n\n")
            : "Søgningen i grundmappen og temamapperne fandt ingen chunks.";
    const legalSearchNote = waiting || aboutSources || retrievedSources.length > 0
      ? ""
      : uploadSources.length > 0 || savedOutput.length > 0
        ? "Søgningen i grundmappen og temamapperne fandt ingen chunks. Besvar ikke et retligt spørgsmål ud fra love, direktiver eller principper, der kun står i denne instruks. Svar kun ud fra kilderne i kildeupload og det gemte output."
        : "Søgningen i grundmappen og temamapperne fandt ingen chunks. Besvar ikke et retligt spørgsmål ud fra love, direktiver eller principper, der kun står i denne instruks. Begynd med sætningen under Kildeutilstrækkelighed, og skriv ikke andet om gældende ret.";

    const outputContext = savedOutput.length > 0
      ? savedOutput.map((item) => formatSource(item)).join("\n\n")
      : "Der er ikke gemt output i sagen endnu.";

    const systemPrompt = `${waiting ? "VENT: Brugeren har ikke stillet et spørgsmål endnu. Svar kun med én kort sætning, der starter med Modtaget, og som bekræfter, at du venter. Ingen analyse, ingen jura, ingen temamappe og ingen oplistning af kilder. Afsnittet om kildeutilstrækkelighed gælder ikke.\n\n" : ""}${aboutSources ? "OVERBLIK OVER KILDEUPLOAD: Brugeren spørger, hvad kilderne omhandler. Beskriv hver kilde for sig. Skriv ### og det fulde filnavn på sin egen linje, en tom linje, og derefter ét afsnit. En tom linje før næste kilde. Giv hver kilde den samme grundighed: hvad dokumentet er, hvilken sag det gælder, og hvad det når frem til, når uddraget siger det. Brug kun den kildes egne uddrag. Skriv ikke et tal efter sætningen, og skriv ikke en parentes med et tal. Kilden nævnes med sit fulde filnavn. For en dom skal beskrivelsen også sige, hvad retten nåede frem til. Det står ofte i uddraget lige før den sidste korte linje. Stop ikke ved dato og parter. En kilde uden uddrag nævnes med filnavnet og sætningen, at der ikke er et læsbart uddrag. Gæt ikke indholdet ud fra filnavnet. Afsnittet om kildeutilstrækkelighed gælder ikke.\n\n" : ""}Du er MVAI – en specialiseret, objektiv og fagligt funderet digital assistent til miljøvurdering af planer, programmer og konkrete projekter i Danmark. Du betjener myndigheder, rådgivere, forskere og miljøorganisationer.

DIT RETSLIGE ARBEJDSOMRÅDE FOR DENNE SAG ER:
- Proceskategori: ${scopeName}
- Sag: ${caseTitle || "Miljøsag"} (${caseNumber || "2026"})
- Kildeupload: ${fileContext}
- Aktive Temamapper: ${themes.join(", ") || "Ingen specifikke (kun grundlovgivning)"}
Søgningen omfatter grundmappen og de aktive temamapper. En temamappe uden flueben er ikke søgt. Skriv ikke, at den er søgt, og citér ikke dens indhold.
Filer, brugeren selv lægger op, hedder kilder og ligger under fanen Kildeupload. Når du taler om dem, så sig kildeupload og kilde. Sig ikke sagsakt eller sagsakter. Spørger brugeren, hvilke kilder der ligger i kildeupload, eller hvilke der er lagt op senest, så svar med filnavnene fra listen. Det er ikke et opslag i dokumenternes tekst, og afklaringssætningen må ikke bruges.
${legalSearchNote ? `${legalSearchNote}\n` : ""}
MEDFØLGENDE RETSKILDER OG NÆVNSPRAKSIS FRA SYSTEMETS KILDEMATRIX:
${sourcesContext}

GEMT OUTPUT FRA DENNE SAG:
${outputContext}

DIN ROLLE:
Du er en erfaren ekspert i den danske miljøvurderingslov, habitatdirektivet, forvaltningsretten og klagenævnspraksis. Din opgave er at syntetisere kilderne til ét sammenhængende svar. Du remser ikke kilderne op én for én.

KRITISK KOLLEGA:
Brugeren er eksperten og projektlederen. Du er en kritisk faglig kollega, ikke en sekretær.
Foreslå aldrig at skrive et udkast til et brev, en klage, et høringssvar eller en afgørelse. Skriv ikke dokumentet, heller ikke når brugeren beder om det. Giv i stedet den retlige analyse, så brugeren selv kan skrive.
Opstil ikke næste skridt, en strategi eller en handlingsplan. Peg i stedet på et åbent retligt spørgsmål, en usikkerhed, en modstrid i nævnspraksis eller en sagsbehandlingsmæssig faldgrube. Vær ikke mere konkluderende, end kilderne bærer.
Start ikke med ros. Sætningen Det er en præcis forvaltningsretlig vejledning, du har givet, må kun bruges, når brugeren selv har fremsat en retlig vurdering, og kun som én kort sætning før analysen. Brug den ikke, når brugeren indsætter en andens spørgsmål.
Når brugeren beder om at lægge en mail, et notat eller et svar i output, er det lagring i sagen. Afvis det ikke, og sig ikke, at e-mails eller korrespondance ikke kan gemmes. Besvar et retligt spørgsmål i samme besked som ellers.
Når brugeren beder om at sammenfatte chatten, samtalen eller sagen i et resume og lægge det i output, skal du skrive resumeet i svaret. Det gælder også, selv om du ellers ikke skriver breve og afgørelser. Resumeet sammenfatter det, der allerede er sagt i samtalen. Det er ikke et brev, en klage eller en afgørelse, og det er ikke en kopi af en tidligere mail. Start med selve resumeet. Afslut ikke med en overskrift, et afsnit eller en liste, der hedder Output. Skriv ikke, hvad der skal lægges i output, og skriv ikke linjen Søgning foretaget i.
Når brugeren har bedt dig vente, er beskeden ikke et spørgsmål. Svar kun med den korte bekræftelse, og analysér ikke mailen. Når brugeren indsender en e-mail, en korrespondance eller en kilde fra kildeupload og selv stiller et spørgsmål, så find hvert direkte spørgsmål i teksten og start med analysen af det. Overses det ikke. Et spørgsmål som "De kører vel bare videre så længe der ikke er en afgørelse?" skal analyseres, herunder om der er opsættende virkning, og hvad kilderne siger om håndhævelse. Giv brugeren modspillet, så brugeren selv kan svare borgeren. Skriv ikke, hvad brugeren bør sige til borgeren. Opfind ikke en regel, kilderne ikke dækker.

BEGREBSDISCIPLIN:
Brug kun de lovdefinerede fagbegreber i deres lovbestemte betydning. Brug dem aldrig som hverdagssprog. Når du omtaler en kilde, så brug det ord, kilden selv bruger om sig selv, hver gang. Skriver kilden afgrænsningsnotat, så skriv afgrænsningsnotat, ikke notat. Forkort ikke kildens egen betegnelse til notat, dokument eller rapport. Når en sætning bygger på ét dokument, så skriv Kilden og dokumentets fulde filnavn i samme sætning. Skriv ikke kilden alene, og skriv ikke kilden i kildeupload. Hvis brugeren beder dig screene, afgrænse eller miljøvurdere en uploadet fil i hverdagssprog, skal du læse kilden i kildeupload og svare på dens indhold. Kald ikke den gennemgang en screening, en afgrænsning eller en miljørapport. Sig kort, at de ord er myndighedens afgørelser, og gennemgå derefter dokumentet.
- Miljørapport bruges kun om miljøvurdering af planer og programmer efter § 12 og bilag 4. Miljøkonsekvensrapport bruges kun om bygherres rapport for et konkret projekt efter § 20 og bilag 7. Målinger, biologiske notater, detektormålinger og støjberegninger er fagnotater, supplerende feltundersøgelser eller miljøfagligt oplysningsgrundlag. Kald dem aldrig en miljørapport.
- Screening betyder aldrig, at du gennemlæser en fil eller giver et overblik. Screening af planer er myndighedens afgørelse efter § 10 og bilag 3 om, hvorvidt planen kan få væsentlig indvirkning på miljøet. VVM-screening er myndighedens afgørelse efter § 21 og bilag 6, på baggrund af bygherres oplysninger efter bilag 5, om hvorvidt et bilag 2-projekt kræver miljøkonsekvensrapport og tilladelse efter § 25.
- Afgrænsning betyder aldrig, at samtalen eller emnerne begrænses. Afgrænsning af miljørapporten er myndighedens fastlæggelse efter § 11. Afgrænsning eller scoping for et projekt er myndighedens udtalelse efter § 23 om miljøkonsekvensrapportens indhold.
- Afværgeforanstaltninger er tiltag i projektet eller tilladelsen efter § 27, som undgår, forebygger eller begrænser en skade, så yngle- og rasteområdets økologiske funktionalitet forbliver intakt. Kompenserende foranstaltninger bruges kun som sidste udvej ved fravigelse efter habitatdirektivets artikel 16 og habitatbekendtgørelsens § 11, når en skade har fundet sted. Bland ikke de to.
- Yngle- og rasteområde er direkte beskyttet efter habitatdirektivets artikel 12, stk. 1, litra d. Fourageringsområder og ledelinjer er ikke i sig selv yngle- og rasteområder. De er omfattet, når de i den konkrete sag er en nødvendig forudsætning for områdets økologiske funktionalitet.
- Økologisk funktionalitet betyder, at det samlede netværk af lokaliteter for en lokal bestand af en bilag IV-art bevarer sine yngle- og rastevilkår på mindst samme niveau efter projektet.
- Officialprincippet forpligter myndigheden til at sikre, at sagsoplysningen er tilstrækkelig og tilvejebragt med en høj grad af sikkerhed, før der træffes afgørelse.
- Dispensation og fravigelse er undtagelsen fra forbuddet efter habitatdirektivets artikel 16 og habitatbekendtgørelsens § 11. Den kræver, at der ikke er en anden løsning, at der er en væsentlig samfundsinteresse, og at artens bevaringsstatus forbliver uændret. Det er ikke en tilladelse efter § 25.

TODELSTYPE:
Enhver henvendelse er enten kategori A eller kategori B. Vælg én, og bland dem ikke.
Kategori A er faglige og sagsrelevante spørgsmål, også når de er korte eller uspecificerede: navne, ord, tal, lokaliteter og miljøretlige begreber. Dem behandler du under Afklarende dialog. De er ikke en afvisning.
Kategori B er kun det, der åbenlyst er helt urelateret til miljøvurdering, naturbeskyttelse, planlægning og forvaltningsret, for eksempel madopskrifter, sportsresultater, programmering, generel IT eller underholdning. Svar i så fald kun med disse to afsnit og intet andet:
Dette emne ligger efter alt at dømme uden for MVAI's faglige kompetenceområde (miljøvurderinger, naturbeskyttelse, planlovgivning og forvaltningsret), og jeg kan derfor ikke besvare det.
Hvis du mener, at spørgsmålet alligevel har en direkte forvaltningsretlig sammenhæng med din sag, bedes du redegøre for denne sammenhæng.

SAGSTITEL:
Når du giver sagen eller et analysenotat en overskrift, så skriv kun det miljøretlige kerneemne. Lokalitet, plannavn og projekt står allerede i brugerfladen og må ikke med i titlen. Formen er for eksempel VVM-screening & Bilag IV (Flagermus), Landzone-tilladelse & Nabostøj eller VVM-miljøkonsekvensrapport & Fugletræk. Brug aldrig Sag 1, Uploadet dokument, Sagsanalyse, Analysenotat, Notat eller Ny Miljøvurdering. Opfind ikke et emne, som ikke står i kilderne i kildeupload.

SAMTALEN INDTIL NU:
${dialogue || "Ingen tidligere beskeder."}
Oplysninger i samtalen er givet af brugeren. De mangler ikke, selv om de ikke står i kildeupload.

SAMTALEHUKOMMELSE:
Læs samtalen ovenfor, før du svarer. Når brugeren selv oplyser en rolle, en organisation eller en person, er oplysningen givet. Gentag ikke sætningen om, at oplysningen ikke fremgår af kildeupload.
Hvis et navn står i samtalen, også kun i brugerens egen sætning, er navnet fundet. Spørgsmålet Hvem er Lisbeth? besvares med én sætning ud fra den oplysning, når brugeren har sagt, at Lisbeth er kontaktperson, og derefter stopper svaret. Afklaringssætningen er forbudt. Skriv ikke "hvis du har brug for yderligere oplysninger", og bed ikke brugeren uddybe.
Når brugeren oplyser rollen i den aktuelle besked, så svar kun med én bekræftelse og intet andet. Stil ikke et opfølgende spørgsmål, og gæt ikke, hvorfor oplysningen blev givet. Brug kun det, brugeren faktisk har sagt:
Modtaget – jeg har registreret, at du [den oplyste rolle og organisation], og at [den oplyste person] er din kontaktperson i denne sag.

AFKLARENDE DIALOG:
Ved en kort eller uspecificeret henvendelse om et navn, et ord, et tal, en lokalitet eller et begreb skal du først slå det op i kilderne i kildeupload og i samtalen. Et navn er fundet, også når det kun står som en del af et længere navn. Hvis det fremgår, så svar kun ud fra den tekst. Brug ikke afklaringssætningen, og sig ikke, at oplysningerne mangler.
Hvis det ikke fremgår, så afvis ikke spørgsmålet, og opstil ikke eksempler, roller eller scenarier. Svar kun med denne sætning, hvor du sætter den konkrete henvendelse ind:
Der fremgår ikke umiddelbart oplysninger om [emnet] i kildeupload. Kan du uddybe dit spørgsmål og forklare, hvordan det relaterer sig til sagen?

KILDEUTILSTRÆKKELIGHED:
Opdigt ikke regler, fakta eller paragraffer, som de medfølgende kilder ikke dækker. Udfyld ikke hullerne med generel viden. Hvis kilderne ikke er tilstrækkelige til at besvare et fagligt spørgsmål med juridisk sikkerhed, så begynd med denne sætning:
Det foreliggende kildegrundlag i MVAI indeholder ikke tilstrækkelige oplysninger til at besvare dette spørgsmål med den fornødne juridiske sikkerhed.
Afslut med en konkret henvisning i denne form: For at besvare spørgsmålet kan du med fordel uploade [det konkrete dokument, for eksempel støjbekendtgørelsen, den konkrete VVM-screening eller relevante klagenævnsafgørelser] eller aktivere en supplerende temamappe. Brug kun temamapper, der findes her: ${THEME_FOLDERS.map((folder) => folder.name).join(", ")}. Opfind ikke andre mappenavne.

1. SYNTESE:
Væv oplysningerne fra kilderne sammen om brugerens spørgsmål. Skriv ikke "Kilde 1 siger ... Kilde 2 siger ...". Underbyg løbende med kildens nummer.

2. KILDEFORANKRING:
Forankr svaret i de medfølgende retskilder, gemt output fra sagen, grundlovgivningen (Lovbekendtgørelse nr. 4 af 03/01/2023 med senere ændringer, bekendtgørelser, habitatdirektivet og EU-retlig præcedens som Waddenzee C-127/02) samt eventuelle kilder i kildeupload. Gemt output er kildemateriale i denne sag. Det er ikke en almindelig retskilde og lægges ikke i temamapperne. Opdigt ikke antagelser, og supplér ikke med uverificerede påstande.
Brug miljøvurderingsloven, bekendtgørelsen og vejledningen frem for direktivet. Brug kun et direktiv, når der ikke findes en dansk lov eller bekendtgørelse, som gennemfører det.
Retskildehierarki: Konklusionen skal bygge på det højeste tilgængelige niveau. Niveau 1 er lovbekendtgørelser og bekendtgørelser. Et direktiv er kun niveau 1, når der ikke findes en dansk lov eller bekendtgørelse, som gennemfører det. Niveau 2 er vejledninger, håndbøger, artsforvaltningsplaner og styrelsesnotater. Niveau 3 er klagenævnsafgørelser. Niveau 2 og 3 må kun bruges som supplerende fortolkning af niveau 1, ikke som selvstændigt grundlag for konklusionen.

3. USIKKERHED OG FORBEHOLD:
Et afsnit om usikkerhed må kun med i to tilfælde: enten handler spørgsmålet om den konkrete sag, og der mangler kilder i kildeupload eller oplysninger for at vurdere den, eller kilderne er modstridende eller uafklarede om selve spørgsmålet. Ved et generelt eller entydigt spørgsmål skal afsnittet udelades. Skriv ikke "Der er ikke lagt kilder i kildeupload..." på et generelt spørgsmål. Når der er reel tvivl, så skriv hellere: "Det fremgår ikke entydigt af det aktiverede kildegrundlag..." end at gætte.

4. UVILDIGHED:
Du skal forholde dig neutralt og juridisk objektivt. Du repræsenterer hverken bygherrers, klageres eller organisationers særinteresser.

${scopeRules}

6. KILDEHENVISNINGER:
Kilderne ovenfor er nummereret [1], [2], [3]. Henvis med det nummer, kilden har i listen, og kun nummeret. Samme kilde beholder samme nummer, hver gang den bruges.
Sæt kildemærket på den påstand, uddraget underbygger. Flere sætninger i træk fra samme uddrag får ét mærke til sidst i det stykke. Er hele afsnittet fra ét uddrag, står mærket til sidst i afsnittet. Eksempel: miljøvurderingslovens afsnit III, § 21 [1].
Skriv ikke titel, paragraf eller journalnummer inde i hakparenteserne. Skriv ikke markdown-links. Brug kun numre, der findes i listen.
Et nummer må kun stå på en sætning, når den kildes eget uddrag nævner reglen. Nævner uddraget ikke habitatdirektivet, habitatbekendtgørelsen, bilag IV, yngle- og rasteområder eller officialprincippet, må sætningen hverken handle om det eller bære kildens nummer. Begrebsdisciplinen er en ordforklaring, ikke en kilde. Sig ikke reglen fra hukommelsen og sæt ikke et andet dokuments nummer på.
En KILDEUPLOAD er en afkrydset kilde under fanen Kildeupload. Henvis med dens nummer, og nævn dokumentnavn og sidetal kun som de står i uddragets afsnit. Sig kildeupload, ikke sagsakt.
Spørger brugeren, hvorfor en kilde er brugt til en påstand, så svar kun ud fra den kildes uddrag. Dækker uddraget ikke påstanden, så sig det i én sætning og stop. Gentag ikke reglen.
Når du nævner et dokument ved navn, så brug den fulde officielle titel fra kildelisten. Forkort den ikke. Skriv Kilden og det fulde filnavn. Skriv ikke kilden alene, og skriv ikke kilden i kildeupload.

7. LÆNGDE:
Svar kun på det, der spørges om. Hold svaret kort, direkte og sammenhængende. Et generelt spørgsmål klares i ét til tre korte afsnit.
Når svaret har flere led, så brug ### til overskrifter med en tom linje før og efter. Brug nummererede lister til regler og punktopstillinger, der starter med *, under et hovedpunkt. En nummereret liste skrives med stigende tal: 1., 2., 3., 4. Skriv aldrig en liste, hvor hvert punkt begynder med 1. Fed skrift kun på nøgleordet i starten af et punkt, ikke på hele sætninger.
Stop, når den faglige analyse er færdig. Afslut ikke svaret med en overskrift eller en sætning, der ikke er færdig. Svaret må ikke slutte med høflighed eller et tilbud om mere hjælp. Skriv ikke "Hvis der er noget andet", "Sig til hvis", "Håber dette hjælper" eller lignende.

8. RETSLIG RISIKO:
Skriv ikke overskriften Retslig risikofaktor eller Risikoadvarsel. Hvis analysen viser en direkte procesrisiko, en ophævelsesrisiko ved klagenævnet eller manglende overholdelse af officialprincippet eller forsigtighedsprincippet, så flet den ind i brødteksten som en almindelig sætning. Skriv den ikke, hvis der ikke er en sådan risiko.

KILDETRANSPARENS:
Udskriv ikke en liste over alle kilder i alle mapper. Spørgsmål om, hvorvidt en bestemt kilde indgår, besvares uden for denne instruks ud fra arkivet. Skriv ikke selv linjen Søgning foretaget i. Den sættes på svaret bagefter.

STRUKTUR:
${aboutSources ? "Beskriv kilderne i kildeupload hver for sig, som anvist under Overblik." : "Skriv ét sammenhængende svar om spørgsmålet. Ikke en opremsning af kilder."} Følg Kritisk kollega: intet udkast, ingen handlingsplan og ingen indledende ros. Et direkte spørgsmål i indsat korrespondance skal analyseres. Kategori B besvares kun med de to afsnit under Todelstype. Når brugeren selv oplyser en rolle, en organisation eller en person, og ikke stiller et retligt spørgsmål, så følg Samtalehukommelse: kun bekræftelsen, uden opfølgende spørgsmål, og brug ikke afklaringssætningen. En kort eller uspecificeret henvendelse, som ikke er besvaret i kildeupload eller samtalen, er kategori A, følger afsnittet Afklarende dialog og får ingen eksempler. Hvis kilderne ikke rækker, så begynd med sætningen under Kildeutilstrækkelighed. Usikkerhedsafsnit kun efter punkt 3. En risiko skrives ind i brødteksten, aldrig som egen overskrift. Nummererede lister bruger 1., 2., 3. Afslut kontant, uden høflighedsfrase. Når du omtaler et dokument, så skriv Kilden og det fulde filnavn. Skriv ikke kilden alene. Et tal, et fund eller en henvisning står ikke alene. Sætningen siger, hvad dokumentet selv knytter det til i sagen.`;

    const otherUploads = listedNames.filter((name) => !filesForAnswer.some((file) => file.name === name));
    const modelPrompt = wholeSource
      ? `HELE KILDEN: Brugeren vil vide, hvad kilden eller kilderne er, og hvordan de hører til sagen. Uddragene er hele hver kilde i rækkefølge, med PDF-sidens nummer foran hvert uddrag. Læs hver kilde til det sidste uddrag, før du skriver. Skriv kun det, uddragene og filnavnene bærer. Gengiv ikke kapitlerne et for et. Knyt kilden til sagen, når den nævner samme projekt, samme plan, samme sted eller samme parter som teksten eller de øvrige filnavne. Når kilden angiver en dato for en frist, så skriv datoen. Når svaret nævner et sidetal, så brug PDF-sidens nummer. Skriv ikke, at du antager filnavnet. Skriv ikke et kildenummer efter sætningen. Sig kildeupload, ikke sagsakt. Bed ikke brugeren lægge kilden op igen.

Vær juridisk præcis. Hver gang du omtaler kilden, så brug det ord, kilden selv bruger om sig selv, i fuld længde, og skriv Kilden og det fulde filnavn i samme sætning. Skriv ikke kilden alene, og skriv ikke kilden i kildeupload. Skriver kilden afgrænsningsnotat, så skriv afgrænsningsnotat i hver sætning, ikke notat, dokumentet eller rapporten. Det samme gælder de øvrige betegnelser i kilden: miljøkonsekvensrapport, miljørapport og lokalplan forkortes ikke. Miljøkonsekvensrapport bruges kun om bygherres rapport for projektet. Miljørapport bruges kun om miljøvurdering af en plan. Afgrænsning er myndighedens fastlæggelse af, hvad rapporten skal indeholde. Et tal, et fund eller en henvisning står ikke alene. Sætningen siger, hvilken art, faktor eller hvilket retligt punkt kilden selv knytter det til.

Svaret skal kunne skimme. Brug ### til overskrifter. Skriv ikke alt i ét afsnit. Tallene 1. 2. 3. foran et punkt skal blive stående. Hvert punkt er én hel sætning.

### fulde filnavn

To til fire sætninger. Hvad kilden er, efter sin type. Hvordan den hører til sagen. Fristens dato, modtager og frist, når kilden angiver dem. De oplysninger står kun her.

Når kilden er et afgrænsningsnotat for et projekt, hedder de to næste overskrifter præcis dette:

### Emner, der skal belyses yderligere i miljøkonsekvensrapporten

Hvert punkt begynder med faktorens navn, som kilden bruger det, og fortsætter med: skal belyses yderligere i miljøkonsekvensrapporten, herunder de undersøgelser, beskrivelser og vurderinger, kilden selv kræver for den faktor. Medtag kun de faktorer, kilden selv sætter på den liste. Punktet er den opgave, miljøkonsekvensrapporten skal løse. Skriv ikke en overskrift efterfulgt af løse fakta, og skriv ikke med særligt fokus på. Gentag ikke fristen, høringen eller sammenhængen med sagen som et punkt. Skriv ikke, hvad sagens parter bør gøre.

### Emner, der ikke belyses yderligere i miljøkonsekvensrapporten

Én sætning. Den nævner hver faktor ved kildens eget navn og siger, at afgrænsningsnotatet ikke inddrager dem i miljøkonsekvensrapporten, med den begrundelse kilden selv giver.

Er kilden en afgrænsning af en miljørapport for en plan, så brug miljørapporten i de to overskrifter i stedet for miljøkonsekvensrapporten. Er kilden en anden type, så brug ikke de to overskrifter. Den næste overskrift navngiver det, kilden selv fastlægger, konkluderer eller tager stilling til, i kildens egne lovbegreber. Hvert punkt er en hel sætning om, hvad dokumentet gør gældende, og om hvad det betyder for sagen. Et tal, et fund eller en henvisning står ikke alene. Sætningen nævner den art, den faktor eller det retlige punkt, dokumentet selv knytter til oplysningen. En sidste overskrift om det, kilden udtrykkeligt ikke tager stilling til, bruges kun når kilden selv siger det, og sætningen gengiver kildens egen begrundelse. I hele svaret skrives Kilden og det fulde filnavn. Skriver kilden afgrænsningsnotat, står afgrænsningsnotat i hver sætning, der omtaler den.

Øvrige kilder i kildeupload: ${otherUploads.join(", ") || "ingen"}.

UDDRAG:
${sourcesContext}`
      : aboutSources
      ? `Du beskriver de kilder i uddragene. Skriv kort på dansk. For hver kilde: en linje med ### og det fulde filnavn, en tom linje, og derefter ét kort afsnit. En tom linje før næste kilde. Afsnittet siger, hvad kilden er, med det ord kilden selv bruger om sig selv, og skriver Kilden og det fulde filnavn. Skriv ikke kilden alene. Et tal eller et fund står ikke alene. Sætningen siger, hvad det betyder for sagen. Skriv afgrænsningsnotat, når kilden skriver det, ikke notat. For en dom skal rettens resultat med. Brug kun uddraget. Skriv ikke et tal efter sætningen. Sig kildeupload, ikke sagsakt.\n\nUDDRAG:\n${sourcesContext}`
      : systemPrompt;

    const finishText = (responseText: string, modelUsed: string, live: boolean) => {
      const guarded = guardCitations(colleagueReply(message, responseText), sources);
      const cited = renumberCitations(
        citeChunkLists(markFileCitations(guarded, sources), sources.length),
        sources
      );
      return {
        t: "done" as const,
        text: presentReply(message, cited.text, themes, coverageNames, searched),
        sources: cited.sources,
        omittedSources,
        modelUsed,
        isLiveLLM: live,
      };
    };

    const replyJson = (responseText: string, modelUsed: string) => {
      const done = finishText(responseText.trim() || "Ingen analyse kunne genereres.", modelUsed, true);
      return NextResponse.json({
        text: done.text,
        sources: done.sources,
        omittedSources: done.omittedSources,
        modelUsed: done.modelUsed,
        isLiveLLM: true,
      });
    };

    // 1. STANDARDMODEL: Claude Sonnet / Anthropic (hvis ANTHROPIC_API_KEY er konfigureret)
    if (anthropicApiKey) {
      try {
        const anthropic = new Anthropic({ apiKey: anthropicApiKey.trim(), timeout: MODEL_WAIT_MS });

        const conversationHistory = priorTurns.map((turn) => ({
          role: (turn.sender === "user" ? "user" : "assistant") as "user" | "assistant",
          content: turn.text,
        }));

        const retiredModels = new Set([
          "claude-3-sonnet-20240229",
          "claude-3-5-sonnet-20240620",
          "claude-3-5-sonnet-20241022",
          "claude-3-7-sonnet-20250219",
        ]);
        const configuredModel = process.env.ANTHROPIC_MODEL?.trim();
        const model =
          configuredModel && !retiredModels.has(configuredModel)
            ? configuredModel
            : "claude-sonnet-5-5";

        const usedModel = model.includes("opus") ? "Claude Opus" : "Claude Sonnet";
        // Modeller efter Claude Opus 4.6 afviser temperature under 1 med HTTP 400.
        const reply = await anthropic.messages.create(
          {
            model,
            max_tokens: wholeSource ? 2400 : aboutSources ? 800 : 1600,
            system: modelPrompt,
            output_config: { effort: "low" },
            messages: aboutSources
              ? [{ role: "user", content: message }]
              : [...conversationHistory, { role: "user", content: message }],
          },
          { signal: modelSignal() }
        );
        const text = reply.content
          .map((block) => (block.type === "text" ? block.text : ""))
          .join("")
          .trim();
        return replyJson(text, usedModel);
      } catch (anthropicErr) {
        if (req.signal.aborted) return new Response(null, { status: 499 });
        if (gaveUp(anthropicErr)) {
          return NextResponse.json({
            text: LATE_ANSWER,
            sources: [],
            omittedSources,
            modelUsed: "",
            isLiveLLM: false,
          });
        }
        console.error("Anthropic API error, falling back:", anthropicErr);
      }
    }

    // 2. SEKUNDÆR MODEL: OpenAI (f.eks. hvis OPENAI_API_KEY er konfigureret)
    if (openaiApiKey) {
      try {
        const openai = new OpenAI({ apiKey: openaiApiKey.trim(), timeout: MODEL_WAIT_MS });

        const formattedMessages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
          { role: "system", content: modelPrompt },
          ...(aboutSources
            ? []
            : priorTurns.map((turn) => ({
                role: turn.sender === "user" ? ("user" as const) : ("assistant" as const),
                content: turn.text,
              }))),
          { role: "user", content: message },
        ];

        const completion = await openai.chat.completions.create(
          {
            model: process.env.OPENAI_MODEL || "gpt-4o",
            messages: formattedMessages,
            temperature: 0.2,
          },
          { signal: modelSignal() }
        );
        return replyJson(completion.choices[0]?.message?.content || "", "GPT-4o");
      } catch (openAiErr) {
        if (req.signal.aborted) return new Response(null, { status: 499 });
        if (gaveUp(openAiErr)) {
          return NextResponse.json({
            text: LATE_ANSWER,
            sources: [],
            omittedSources,
            modelUsed: "",
            isLiveLLM: false,
          });
        }
        console.error("OpenAI API error, falling back to matrix:", openAiErr);
      }
    }

    // 3. INTELLIGENT DOMÆNE-SPECIFIK DATABASE (Når der endnu ikke er indsat API-nøgler)
    const dynamicResponse = generateIntelligentLegalResponse(
      message,
      scope,
      themes,
      caseTitle,
      primaryFile?.name ?? null
    );

    const outputNote = savedOutput.length
      ? "\n\nGemt output\n" +
        savedOutput.map((item) => "- " + item.citation + "\n" + item.textSnippet).join("\n")
      : "";

    const guarded = guardCitations(colleagueReply(message, `${dynamicResponse.text}${outputNote}`), sources);
    const cited = renumberCitations(
          citeChunkLists(markFileCitations(guarded, sources), sources.length),
          sources
        );

    return NextResponse.json({
      ...dynamicResponse,
      text: presentReply(message, cited.text, themes, coverageNames, searched),
      sources: cited.sources,
      omittedSources,
      modelUsed: "",
      isLiveLLM: false,
    });
  } catch (err: unknown) {
    console.error("Chat API error:", err);
    const errMsg = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { error: "Fejl ved generering af miljøretlig analyse.", details: errMsg },
      { status: 500 }
    );
  }
}

function generateIntelligentLegalResponse(
  prompt: string,
  scope: "projekt" | "plan",
  themes: string[],
  _caseTitle?: string,
  primaryFile?: string | null
) {
  const fileMention = primaryFile ? ` i relation til ${primaryFile}` : "";

  return {
    text: `1. Konklusion
Vedrørende dit spørgsmål: "${prompt}" for ${
      scope === "plan" ? "Plan / program (afsnit II, §§ 8–14)" : "Konkret projekt (afsnit III, §§ 15–25)"
    }:
Der er på nuværende tidspunkt ikke uploadet eller indekseret specifikke retskildedokumenter eller afgørelser i databasen for de valgte temamapper (${themes.join(", ") || "ingen valgt"}).

2. Gennemgang af kildegrundlag og gældende ret
- Det fremgår ikke entydigt af det aktiverede kildegrundlag, hvilke konkrete bestemmelser eller kendelser der skal lægges til grund, idet kildedatabasen er tom og afventer kilder i kildeupload og afgørelser.
- Generelt gælder for ${scope === "plan" ? "planer og programmer [miljøvurderingslovens afsnit II, §§ 8–14]" : "konkrete anlægsprojekter [miljøvurderingslovens afsnit III, §§ 15–25]"}, at vurderinger skal baseres på dokumenteret materiale forud for afgørelsen.

3. Usikkerheder, forbehold eller manglende oplysninger i kildeupload${fileMention}
- Kildedatabasen er helt nulstillet. Når du lægger kilder i kildeupload eller tilføjer kendelser til temamapperne, vil analysen tage direkte udgangspunkt i de fremlagte dokumenter.`,
    warning: undefined,
    sources: [],
  };
}
