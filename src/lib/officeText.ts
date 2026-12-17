const TEXT_LIMIT = 40000;

function clean(value: string): string {
  return value.replace(/\u0000/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, TEXT_LIMIT);
}

function xmlText(xml: string, paragraph: RegExp): string {
  return xml
    .replace(/<w:tab\/>/g, "\t")
    .replace(/<w:br\/>/g, "\n")
    .replace(paragraph, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&#(\d+);/g, (_, digits: string) => String.fromCodePoint(Number(digits)));
}

function viewAt(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function sameName(entryName: Uint8Array, wanted: Uint8Array): boolean {
  return entryName.length === wanted.length && entryName.every((byte, index) => byte === wanted[index]);
}

function endOfCentralDirectory(bytes: Uint8Array): number {
  const start = Math.max(0, bytes.length - 22 - 65535);
  for (let offset = bytes.length - 22; offset >= start; offset -= 1) {
    if (bytes[offset] === 0x50 && bytes[offset + 1] === 0x4b && bytes[offset + 2] === 0x05 && bytes[offset + 3] === 0x06) {
      return offset;
    }
  }
  return -1;
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function zipEntry(bytes: Uint8Array, name: string): Promise<Uint8Array | null> {
  const eocd = endOfCentralDirectory(bytes);
  if (eocd < 0) return null;
  const view = viewAt(bytes);
  const count = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  const wanted = new TextEncoder().encode(name);
  for (let index = 0; index < count && offset + 46 <= bytes.length; index += 1) {
    if (bytes[offset] !== 0x50 || bytes[offset + 1] !== 0x4b || bytes[offset + 2] !== 0x01 || bytes[offset + 3] !== 0x02) break;
    const method = view.getUint16(offset + 10, true);
    const compressed = view.getUint32(offset + 20, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const entryName = bytes.subarray(offset + 46, offset + 46 + nameLength);
    offset += 46 + nameLength + extraLength + commentLength;
    if (!sameName(entryName, wanted) || compressed === 0xffffffff) continue;
    if (localOffset + 30 > bytes.length) return null;
    const localName = view.getUint16(localOffset + 26, true);
    const localExtra = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localName + localExtra;
    const data = bytes.subarray(dataStart, dataStart + compressed);
    if (data.length < compressed) return null;
    if (method === 0) return data;
    if (method === 8) return inflateRaw(data);
    return null;
  }
  return null;
}

export async function officePlainText(bytes: Uint8Array, entry: string, paragraph: RegExp): Promise<string> {
  const xml = await zipEntry(bytes, entry);
  if (!xml) return "";
  return clean(xmlText(new TextDecoder().decode(xml), paragraph));
}
