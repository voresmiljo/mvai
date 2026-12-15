import { NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { SHORT_WAIT_MS } from "@/lib/functionDuration";
import { readSearchScope, wideSearch, type SearchScope } from "@/lib/searchScope";
import { THEME_FOLDERS } from "@/lib/themeFolders";

export const maxDuration = 30;

const SCOPE_WAIT_MS = 10_000;

const instruction = `Du afgør, hvad der skal søges, før der svares. Du læser kun spørgsmålet. Du læser ikke kildernes tekst.

Svar kun med JSON på én linje:
{"sources":"all","folders":true,"overview":false}

Udgangspunktet er sources "all" og folders true. Det er alle kilderne på listen og alle de tilvalgte mapper.

sources må kun være en liste af filnavne fra listen, når spørgsmålet kan besvares ud fra det udsnit alene. At en kilde er nævnt, er ikke nok. Beder spørgsmålet også om en sammenhæng med sagen, de øvrige kilder, retten eller det øvrige materiale, skal sources være "all" og folders true.

folders må kun være false, når spørgsmålet handler om de uploadede kilder selv: hvad de er, hvad de indeholder, eller hvad de omhandler. Et emne i kilderne, for eksempel flagermus, ændrer ikke det.

overview må kun være true sammen med folders false, og kun når brugeren vil vide, hvad kilderne er.

sources er de filnavne, spørgsmålet udpeger, også de seneste. Ellers "all" blandt de uploadede kilder, når folders er false.

folders true og sources "all" bruges, når spørgsmålet også beder om sagen, retten, loven, de øvrige kilder eller sammenhængen med det andet materiale.

Listen står med den ældste upload først og den nyeste sidst. At en kilde er primær, gør den ikke nyere. Er du i tvivl, om spørgsmålet også gælder sagen eller retten, så vælg "all" og folders true.`;

function folderNames(ids: unknown): string[] {
  if (!Array.isArray(ids)) return ["Grundmappe"];
  const selected = ids.filter((item): item is string => typeof item === "string");
  const names = ["Grundmappe"];
  for (const id of selected) {
    const name = THEME_FOLDERS.find((folder) => folder.id === id)?.name;
    if (name && !names.includes(name)) names.push(name);
  }
  return names;
}

function promptFor(message: string, names: string[], folders: string[]): string {
  const files = names.length
    ? names.map((name, index) => `${index + 1}. ${name}`).join("\n")
    : "Ingen.";
  return `Spørgsmål:\n${message.slice(0, 4000)}\n\nKilder i kildeupload, ældste først:\n${files}\n\nTilvalgte mapper:\n${folders.join(", ")}`;
}

async function askModel(prompt: string): Promise<string> {
  const anthropicKey = process.env.ANTHROPIC_API_KEY?.trim();
  const retired = new Set([
    "claude-3-sonnet-20240229",
    "claude-3-5-sonnet-20240620",
    "claude-3-5-sonnet-20241022",
    "claude-3-7-sonnet-20250219",
  ]);
  const configured = process.env.ANTHROPIC_MODEL?.trim();
  const model = configured && !retired.has(configured) ? configured : "claude-sonnet-5-5";
  const signal = AbortSignal.timeout(SCOPE_WAIT_MS);

  if (anthropicKey) {
    const anthropic = new Anthropic({ apiKey: anthropicKey, timeout: SCOPE_WAIT_MS });
    const response = await anthropic.messages.create(
      {
        model,
        max_tokens: 300,
        temperature: 0,
        system: instruction,
        output_config: { effort: "low" },
        messages: [{ role: "user", content: prompt }],
      },
      { signal }
    );
    return response.content.map((block) => ("text" in block ? block.text : "")).join("\n").trim();
  }

  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  if (!openaiKey) return "";
  const openai = new OpenAI({ apiKey: openaiKey, timeout: SCOPE_WAIT_MS });
  const completion = await openai.chat.completions.create(
    {
      model: process.env.OPENAI_MODEL || "gpt-4o",
      temperature: 0,
      max_tokens: 300,
      messages: [
        { role: "system", content: instruction },
        { role: "user", content: prompt },
      ],
    },
    { signal }
  );
  return completion.choices[0]?.message?.content?.trim() || "";
}

export async function POST(req: Request) {
  const wide = wideSearch();
  try {
    const body = (await req.json()) as { message?: unknown; names?: unknown; themes?: unknown };
    const message = typeof body.message === "string" ? body.message.trim() : "";
    const names = Array.isArray(body.names)
      ? body.names.filter((item): item is string => typeof item === "string" && item.trim().length > 0).slice(0, 24)
      : [];
    if (!message) return NextResponse.json(wide satisfies SearchScope);
    const raw = await askModel(promptFor(message, names, folderNames(body.themes)));
    if (!raw) return NextResponse.json(wide satisfies SearchScope);
    return NextResponse.json(readSearchScope(raw, names) satisfies SearchScope);
  } catch (error) {
    console.error("Søgeomfang kunne ikke afgøres:", error);
    return NextResponse.json(wide satisfies SearchScope);
  }
}
