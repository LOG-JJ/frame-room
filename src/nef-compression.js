// Nikon HE and HE★ store a JPEG XS stream inside the raw CFA directory.
// Nikon also uses compression tag 34713 for lossless NEFs, so check the stream marker.
export function usesNikonHighEfficiency(buffer) {
  const view = new DataView(buffer);
  if (view.byteLength < 8) return false;
  const order = view.getUint16(0);
  if (order !== 0x4949 && order !== 0x4d4d) return false;
  const littleEndian = order === 0x4949;
  const u16 = offset => view.getUint16(offset, littleEndian);
  const u32 = offset => view.getUint32(offset, littleEndian);
  if (u16(2) !== 42) return false;

  function values(entry, limit = 1) {
    if (entry === undefined) return [];
    const type = u16(entry + 2);
    const count = u32(entry + 4);
    const size = type === 3 ? 2 : type === 4 || type === 13 ? 4 : 0;
    if (!count || !size) return [];
    const length = count * size;
    const start = length <= 4 ? entry + 8 : u32(entry + 8);
    if (start < 8 || start > view.byteLength - length) return [];
    const read = size === 2 ? u16 : u32;
    return Array.from({ length: Math.min(count, limit) }, (_, index) => read(start + index * size));
  }

  const pending = [u32(4)];
  const seen = new Set();
  while (pending.length && seen.size < 64) {
    const directory = pending.pop();
    if (directory < 8 || directory > view.byteLength - 2 || seen.has(directory)) continue;
    seen.add(directory);
    const count = u16(directory);
    const first = directory + 2;
    const next = first + count * 12;
    if (count > 1024 || next > view.byteLength - 4) continue;
    const fields = new Map();
    for (let entry = first; entry < next; entry += 12) {
      const tag = u16(entry);
      if (tag === 259 || tag === 262 || tag === 273 || tag === 324 || tag === 330) fields.set(tag, entry);
    }
    if (values(fields.get(259))[0] === 34713 && values(fields.get(262))[0] === 32803) {
      for (const tag of [273, 324]) {
        const [offset] = values(fields.get(tag));
        if (offset >= 8 && offset <= view.byteLength - 4 && view.getUint32(offset) === 0xff10ff50) return true;
      }
    }
    pending.push(u32(next), ...values(fields.get(330), 64));
  }
  return false;
}
