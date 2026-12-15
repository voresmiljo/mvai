const DB_NAME = "mvai";
const STORE = "case-files";
const TEXT_STORE = "case-text";
const DB_VERSION = 2;

type StoredFile = {
  name: string;
  type: string;
  bytes: ArrayBuffer;
};

export type StoredCaseText = {
  text: string;
  pages: { page: number | null; text: string }[];
};

function openStore(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      if (!db.objectStoreNames.contains(TEXT_STORE)) db.createObjectStore(TEXT_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveCaseFile(id: string, file: File): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  const db = await openStore();
  const bytes = await file.arrayBuffer();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put({ name: file.name, type: file.type, bytes } satisfies StoredFile, id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function deleteCaseFile(id: string): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  const db = await openStore();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE, TEXT_STORE], "readwrite");
    tx.objectStore(STORE).delete(id);
    tx.objectStore(TEXT_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function saveCaseText(id: string, value: StoredCaseText): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  const text = value.text.replace(/\u0000/g, "").slice(0, 40000);
  const pages = value.pages
    .filter((page) => page.text.trim())
    .slice(0, 400)
    .map((page) => ({ page: page.page, text: page.text.replace(/\u0000/g, "").slice(0, 8000) }));
  if (!text.trim() && !pages.length) return;
  const db = await openStore();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(TEXT_STORE, "readwrite");
    tx.objectStore(TEXT_STORE).put({ text, pages } satisfies StoredCaseText, id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function loadCaseText(id: string): Promise<StoredCaseText | null> {
  if (typeof indexedDB === "undefined") return null;
  const db = await openStore();
  const row = await new Promise<StoredCaseText | undefined>((resolve, reject) => {
    const request = db.transaction(TEXT_STORE, "readonly").objectStore(TEXT_STORE).get(id);
    request.onsuccess = () => resolve(request.result as StoredCaseText | undefined);
    request.onerror = () => reject(request.error);
  });
  db.close();
  if (!row || (!row.text?.trim() && !row.pages?.length)) return null;
  return {
    text: typeof row.text === "string" ? row.text : "",
    pages: Array.isArray(row.pages) ? row.pages.filter((page) => page && typeof page.text === "string" && page.text.trim()) : [],
  };
}

export async function loadCaseFile(id: string): Promise<File | null> {
  if (typeof indexedDB === "undefined") return null;
  const db = await openStore();
  const row = await new Promise<StoredFile | undefined>((resolve, reject) => {
    const request = db.transaction(STORE, "readonly").objectStore(STORE).get(id);
    request.onsuccess = () => resolve(request.result as StoredFile | undefined);
    request.onerror = () => reject(request.error);
  });
  db.close();
  if (!row?.bytes || !row.name) return null;
  return new File([row.bytes], row.name, { type: row.type || "application/octet-stream" });
}
