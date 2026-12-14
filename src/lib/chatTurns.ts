export type ChatTurn = { sender: "user" | "ai"; text: string };

const RECENT = 4;
const FACT_COUNT = 6;
const FACT_CAP = 200;
const USER_CAP = 400;
const ANSWER_CAP = 320;
const DIALOGUE_CAP = 2800;

function cleanTurn(item: ChatTurn): ChatTurn | null {
  if (!item || (item.sender !== "user" && item.sender !== "ai") || typeof item.text !== "string") return null;
  const text = item.text.replace(/\s+/g, " ").trim();
  if (!text) return null;
  return { sender: item.sender, text };
}

function isFact(text: string): boolean {
  if (text.length > 400 || text.includes("?")) return false;
  return !/^(?:hvad|hvor(?:dan|for|når)?|hvem|hvilke|kan du|vil du|fortæl|beskriv|gennemg(?:å|aa))/i.test(text);
}

function shorten(item: ChatTurn): ChatTurn {
  const cap = item.sender === "user" ? USER_CAP : ANSWER_CAP;
  return { sender: item.sender, text: item.text.slice(0, cap) };
}

// Hele chatten må ikke sendes med igen. Så bliver hvert nyt spørgsmål langsommere end det første.
export function modelDialogue(history: ChatTurn[]): ChatTurn[] {
  const clean = history.map(cleanTurn).filter((item): item is ChatTurn => item !== null);
  const recent = clean.slice(-RECENT).map(shorten);
  const facts: ChatTurn[] = [];
  for (let index = clean.length - RECENT - 1; index >= 0 && facts.length < FACT_COUNT; index -= 1) {
    const item = clean[index];
    if (item.sender !== "user" || !isFact(item.text)) continue;
    facts.push({ sender: "user", text: item.text.slice(0, FACT_CAP) });
  }
  facts.reverse();
  const picked = [...facts, ...recent];
  while (picked.reduce((sum, item) => sum + item.text.length, 0) > DIALOGUE_CAP && picked.length > 1) {
    picked.shift();
  }
  if (picked.length === 1 && picked[0].text.length > DIALOGUE_CAP) {
    picked[0] = { ...picked[0], text: picked[0].text.slice(0, DIALOGUE_CAP) };
  }
  return picked;
}
