import { withoutPrintedFolio } from "@/lib/kildeCitation";

const PAGE_LIMIT = 8000;

function pageText(value: string): string {
  return value.replace(/\u0000/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, PAGE_LIMIT);
}

// Pdf læses i browseren. Serveren kører én fil ad gangen, og en kø af pdf-filer tager mange minutter.
export async function pagesFromPdf(bytes: Uint8Array): Promise<{ page: number; text: string }[]> {
  const { extractText } = await import("unpdf");
  const result = await extractText(bytes, { mergePages: false });
  const list = Array.isArray(result.text) ? result.text : [result.text || ""];
  return list
    .map((text, index) => {
      const page = index + 1;
      return { page, text: withoutPrintedFolio(pageText(typeof text === "string" ? text : ""), page) };
    })
    .filter((item) => item.text);
}

export function readPdfPages(bytes: Uint8Array, ms = 20_000): Promise<{ page: number; text: string }[]> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("pdf-timeout")), ms);
    pagesFromPdf(bytes).then(
      (pages) => {
        clearTimeout(timer);
        resolve(pages);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}
