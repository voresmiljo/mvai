export const ANSWER_FAULTS = [
  { id: "sentence", label: "Sætningen stemmer ikke med det uddrag, kilden åbner." },
  { id: "file", label: "Oplysningen står i den uploadede fil, men ikke i de uddrag, svaret bygger på." },
  { id: "source", label: "Den lov, vejledning eller kendelse, svaret skulle bruge, er ikke blandt kilderne." },
] as const;

export type AnswerFault = (typeof ANSWER_FAULTS)[number]["id"];

export function answerFaultLabel(id: string): string {
  return ANSWER_FAULTS.find((fault) => fault.id === id)?.label || "";
}
