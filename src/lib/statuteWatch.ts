import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { STATUTE_LIST, type StatuteEntry } from "@/lib/statuteList";

const API = "https://retsinformation-api.dk/v1/lovgivning";
const BUCKET = "statute-watch";
const FILE = "seneste.json";

export type StatuteStatus = "gaeldende" | "afventer" | "ikke-naaet";

export type StatuteWatchRow = {
  id: string;
  navn: string;
  fil: string;
  iArkivet: string;
  status: StatuteStatus;
  gaeldende: string;
  aar: number | null;
  nummer: number | null;
  note: string;
};

export type StatuteWatchReport = {
  tjekket: string;
  naeste: string;
  erstattet: false;
  love: StatuteWatchRow[];
};

type AtDateBody = {
  short_name?: string;
  resolved_year?: number | null;
  resolved_number?: number | null;
  lineage_note?: string | null;
};

export const WATCH_SCHEDULE = "Hver dag kl. 6 dansk tid om vinteren og kl. 7 om sommeren.";

export function inForce(entry: StatuteEntry, body: AtDateBody): Pick<StatuteWatchRow, "status" | "gaeldende" | "aar" | "nummer" | "note"> {
  const year = body.resolved_year || entry.year;
  const number = body.resolved_number || entry.number;
  const shortName = (body.short_name || "").trim();
  if (year !== entry.year || number !== entry.number) {
    return {
      status: "afventer",
      gaeldende: shortName || `${year}/${number}`,
      aar: year,
      nummer: number,
      note: body.lineage_note || `${entry.year}/${entry.number} er afløst. Arkivet er ikke ændret.`,
    };
  }
  return {
    status: "gaeldende",
    gaeldende: shortName || `${entry.year}/${entry.number}`,
    aar: entry.year,
    nummer: entry.number,
    note: "",
  };
}

function listedLabel(entry: StatuteEntry): string {
  return `${entry.year}/${entry.number}`;
}

export async function checkStatutes(today = new Date()): Promise<StatuteWatchReport> {
  const date = today.toISOString().slice(0, 10);
  const love: StatuteWatchRow[] = [];
  for (const entry of STATUTE_LIST) {
    try {
      const response = await fetch(`${API}/${entry.year}/${entry.number}/versions/at/${date}`, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(25_000),
      });
      if (!response.ok) {
        love.push({
          id: entry.id,
          navn: entry.name,
          fil: entry.pdfFileName,
          iArkivet: listedLabel(entry),
          status: "ikke-naaet",
          gaeldende: "",
          aar: null,
          nummer: null,
          note: `Retsinformation svarede ${response.status}.`,
        });
        continue;
      }
      const body = (await response.json()) as AtDateBody;
      const found = inForce(entry, body);
      love.push({
        id: entry.id,
        navn: entry.name,
        fil: entry.pdfFileName,
        iArkivet: listedLabel(entry),
        ...found,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "ukendt fejl";
      love.push({
        id: entry.id,
        navn: entry.name,
        fil: entry.pdfFileName,
        iArkivet: listedLabel(entry),
        status: "ikke-naaet",
        gaeldende: "",
        aar: null,
        nummer: null,
        note: message,
      });
    }
  }
  return {
    tjekket: new Date().toISOString(),
    naeste: WATCH_SCHEDULE,
    erstattet: false,
    love,
  };
}

function projectUrl(): string {
  const raw = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  if (/^https?:\/\//i.test(raw)) return raw;
  if (/^[a-z0-9]+$/i.test(raw)) return `https://${raw}.supabase.co`;
  return "";
}

function watchClient(): SupabaseClient | null {
  const url = projectUrl();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!url || !key) return null;
  return createClient(url, key);
}

export async function storeStatuteWatch(report: StatuteWatchReport): Promise<boolean> {
  const supabase = watchClient();
  if (!supabase) return false;
  const body = JSON.stringify(report);
  const { error } = await supabase.storage.from(BUCKET).upload(FILE, new Blob([body], { type: "application/json" }), {
    upsert: true,
    contentType: "application/json",
  });
  return !error;
}
