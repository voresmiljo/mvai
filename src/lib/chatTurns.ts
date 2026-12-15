export type ChatTurn = { sender: "user" | "ai"; text: string };

const RECENT = 4;
const USER_CAP = 400;
const ANSWER_CAP = 320;

// Hele chatten må ikke sendes med igen. Så bliver hvert nyt spørgsmål langsommere, og svaret når ikke frem.
export function modelDialogue(history: ChatTurn[]): ChatTurn[] {
  const clean: ChatTurn[] = [];
  for (const item of history) {
    if (!item || (item.sender !== "user" && item.sender !== "ai") || typeof item.text !== "string") continue;
    const text = item.text.replace(/\s+/g, " ").trim();
    if (!text) continue;
    clean.push({
      sender: item.sender,
      text: text.slice(0, item.sender === "user" ? USER_CAP : ANSWER_CAP),
    });
  }
  return clean.slice(-RECENT);
}
