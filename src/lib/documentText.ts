import { withoutPrintedFolio } from "@/lib/kildeCitation";
import { officePlainText } from "@/lib/officeText";

const TEXT_LIMIT = 40000;

function clean(value: string): string {
  return value.replace(/\u0000/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, TEXT_LIMIT);
}

async function pdfPages(bytes: Uint8Array): Promise<string[]> {
  const { extractText } = await import("unpdf");
  const result = await extractText(bytes, { mergePages: false });
  return Array.isArray(result.text) ? result.text : [result.text || ""];
}

async function textFromPdf(bytes: Uint8Array): Promise<string> {
  return (await pdfPages(bytes)).join("\n\n");
}

function textFromRtf(bytes: Uint8Array): string {
  const raw = new TextDecoder("latin1").decode(bytes);
  const decoded = raw
    .replace(/\\par[d]?/g, "\n")
    .replace(/\\'([0-9a-f]{2})/gi, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)))
    .replace(/\\[a-z]+-?\d* ?/gi, "")
    .replace(/[{}]/g, "");
  return clean(decoded);
}

function textFromLegacyDoc(bytes: Uint8Array): string {
  const parts: string[] = [];
  let current = "";
  for (let index = 0; index + 1 < bytes.length; index += 2) {
    const code = bytes[index] + (bytes[index + 1] << 8);
    if (code >= 32 && code <= 0xff) current += String.fromCharCode(code);
    else {
      if (current.length > 40) parts.push(current);
      current = "";
    }
  }
  if (current.length > 40) parts.push(current);
  return clean(parts.join("\n"));
}

export type DocumentPage = { page: number | null; text: string };

function pageText(value: string): string {
  return value.replace(/\u0000/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, 8000);
}

export async function pagesFromDocument(name: string, bytes: Uint8Array): Promise<DocumentPage[]> {
  const lower = name.toLowerCase();
  try {
    if (lower.endsWith(".pdf") || (bytes[0] === 0x25 && bytes[1] === 0x50)) {
      const pages = (await pdfPages(bytes))
        .map((text, index) => {
          const page = index + 1;
          return { page, text: withoutPrintedFolio(pageText(text), page) };
        })
        .filter((item) => item.text);
      return pages;
    }
  } catch {
    return [];
  }
  const text = await textFromDocument(name, bytes);
  return text ? [{ page: null, text }] : [];
}

export async function textFromDocument(name: string, bytes: Uint8Array): Promise<string> {
  const lower = name.toLowerCase();
  try {
    if (lower.endsWith(".pdf") || (bytes[0] === 0x25 && bytes[1] === 0x50)) return clean(await textFromPdf(bytes));
    if (lower.endsWith(".docx")) return officePlainText(bytes, "word/document.xml", /<\/w:p>/g);
    if (lower.endsWith(".odt")) return officePlainText(bytes, "content.xml", /<\/text:p>/g);
    if (lower.endsWith(".rtf")) return textFromRtf(bytes);
    if (lower.endsWith(".doc")) return textFromLegacyDoc(bytes);
    return clean(new TextDecoder().decode(bytes));
  } catch {
    return "";
  }
}
