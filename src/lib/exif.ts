/*
 * The few EXIF fields of a JPEG photo a moderator of hike claims sees as a
 * hint (docs/xp-claims.md): when it was taken, where (GPS), on what camera.
 * Read in the browser from the original file, before the photo is resized
 * (resizing drops EXIF). A file without EXIF or not a JPEG gives null.
 */

export type PhotoExif = {
  /** DateTimeOriginal (or DateTime) as ISO without a zone: «2026-07-15T09:30:00». */
  date?: string;
  lat?: number;
  lng?: number;
  /** Make and model. */
  camera?: string;
};

const TYPE_SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };

/** Reads the EXIF block of a JPEG: null when there is none or it is broken. */
export function readJpegExif(buffer: ArrayBuffer): PhotoExif | null {
  try {
    return parse(new DataView(buffer));
  } catch {
    return null;
  }
}

function parse(view: DataView): PhotoExif | null {
  if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return null;
  let offset = 2;
  while (offset + 4 <= view.byteLength) {
    if (view.getUint8(offset) !== 0xff) return null;
    const marker = view.getUint8(offset + 1);
    // Start of scan or end of image: no EXIF before the picture.
    if (marker === 0xda || marker === 0xd9) return null;
    const length = view.getUint16(offset + 2);
    if (marker === 0xe1 && readAscii(view, offset + 4, 4) === "Exif") {
      return readTiff(view, offset + 10);
    }
    offset += 2 + length;
  }
  return null;
}

function readAscii(view: DataView, start: number, length: number): string {
  let s = "";
  for (let i = 0; i < length && start + i < view.byteLength; i++) {
    const c = view.getUint8(start + i);
    if (c === 0) break;
    s += String.fromCharCode(c);
  }
  return s;
}

type Tag = { type: number; count: number; valueAt: number };

function readTiff(view: DataView, tiff: number): PhotoExif | null {
  const little = view.getUint16(tiff) === 0x4949;
  const u16 = (at: number) => view.getUint16(at, little);
  const u32 = (at: number) => view.getUint32(at, little);
  if (u16(tiff + 2) !== 42) return null;

  const readIfd = (at: number): Map<number, Tag> => {
    const tags = new Map<number, Tag>();
    if (at <= 0 || tiff + at + 2 > view.byteLength) return tags;
    const n = u16(tiff + at);
    for (let i = 0; i < n; i++) {
      const e = tiff + at + 2 + i * 12;
      if (e + 12 > view.byteLength) break;
      const type = u16(e + 2);
      const count = u32(e + 4);
      const size = (TYPE_SIZE[type] ?? 1) * count;
      tags.set(u16(e), { type, count, valueAt: size <= 4 ? e + 8 : tiff + u32(e + 8) });
    }
    return tags;
  };
  const text = (t: Tag | undefined) =>
    t && t.type === 2 ? readAscii(view, t.valueAt, t.count).trim() : "";
  const rationals = (t: Tag | undefined): number[] => {
    if (!t || t.type !== 5) return [];
    const out: number[] = [];
    for (let i = 0; i < t.count; i++) {
      const d = u32(t.valueAt + i * 8 + 4);
      out.push(d ? u32(t.valueAt + i * 8) / d : 0);
    }
    return out;
  };

  const ifd0 = readIfd(u32(tiff + 4));
  const exifPointer = ifd0.get(0x8769);
  const gpsPointer = ifd0.get(0x8825);
  const exif = exifPointer ? readIfd(u32(exifPointer.valueAt)) : new Map<number, Tag>();
  const gps = gpsPointer ? readIfd(u32(gpsPointer.valueAt)) : new Map<number, Tag>();

  const out: PhotoExif = {};
  const raw = text(exif.get(0x9003)) || text(ifd0.get(0x0132));
  const m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(raw);
  if (m && m[1] !== "0000") out.date = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`;

  const toDegrees = (parts: number[], ref: string, negative: string) => {
    if (parts.length < 3) return null;
    const v = parts[0]! + parts[1]! / 60 + parts[2]! / 3600;
    return Math.round((ref === negative ? -v : v) * 1e6) / 1e6;
  };
  const lat = toDegrees(rationals(gps.get(0x0002)), text(gps.get(0x0001)), "S");
  const lng = toDegrees(rationals(gps.get(0x0004)), text(gps.get(0x0003)), "W");
  if (lat !== null && lng !== null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat || lng)) {
    out.lat = lat;
    out.lng = lng;
  }

  const camera = [text(ifd0.get(0x010f)), text(ifd0.get(0x0110))].filter(Boolean).join(" ");
  if (camera) out.camera = camera.slice(0, 80);
  return Object.keys(out).length ? out : null;
}
