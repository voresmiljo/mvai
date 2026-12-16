export type SearchScope = {
  names: string[] | null;
  folders: boolean;
  overview: boolean;
  whole?: boolean;
};

export function wideSearch(): SearchScope {
  return { names: null, folders: true, overview: false };
}

export function readSearchScope(raw: string, names: string[]): SearchScope {
  const wide = wideSearch();
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return wide;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.slice(start, end + 1));
  } catch {
    return wide;
  }
  if (!parsed || typeof parsed !== "object") return wide;
  const row = parsed as { sources?: unknown; folders?: unknown; overview?: unknown };
  const folders = row.folders === false ? false : true;
  const overview = row.overview === true && !folders;
  if (row.sources === "all" || !Array.isArray(row.sources)) return { names: null, folders, overview };
  const wanted = new Set(
    row.sources
      .filter((item): item is string => typeof item === "string")
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean)
  );
  const picked = names.filter((name) => wanted.has(name.trim().toLowerCase()));
  if (!picked.length || picked.length >= names.length) return { names: null, folders, overview };
  return { names: picked, folders, overview };
}
