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

export function citeChunkLists(text: string, sourceCount: number): string {
  if (sourceCount < 1) return text;
  return text.replace(/\((\d{1,2}(?:\s*,\s*(?:og\s+)?\d{1,2})+)\)/g, (full, inner: string) => {
    const nums = [...inner.matchAll(/\d{1,2}/g)].map((match) => Number(match[0]));
    if (nums.length < 2 || nums.some((n) => n < 1 || n > sourceCount)) return full;
    return nums.map((n) => `[${n}]`).join("");
  });
}
