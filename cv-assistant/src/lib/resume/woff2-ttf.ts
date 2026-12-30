import fontkit from '@pdf-lib/fontkit';

// Motivation vs Logic:
// Motivation: pdf-lib cannot embed the Fontsource woff2 subsets. Without subsetting it embeds the woff2 bytes, which PDF viewers cannot read, and
// with subsetting it copies glyph data it cannot find in the transformed woff2 glyf table, so every glyph comes out blank.
// Logic: read each subset's glyph outlines through fontkit (which decodes woff2) and write them back as a plain TrueType font. The subsets are
// small (a few dozen to a few thousand glyphs), so the output is rebuilt in full and pdf-lib then subsets that TrueType file as usual.
// Limit: hinting and kerning are not carried over; woff2 subsets from Noto are unhinted, and kerning comes from GPOS, which pdf-lib does not use.

type Point = { x: number; y: number; on: boolean };

function contoursOf(commands: Array<{ command: string; args: number[] }>): Point[][] {
  const contours: Point[][] = [];
  let current: Point[] = [];
  const finish = () => { if (current.length) contours.push(current); current = []; };
  for (const { command, args } of commands) {
    if (command === 'moveTo') { finish(); current.push({ x: Math.round(args[0]), y: Math.round(args[1]), on: true }); }
    else if (command === 'lineTo') current.push({ x: Math.round(args[0]), y: Math.round(args[1]), on: true });
    else if (command === 'quadraticCurveTo') {
      current.push({ x: Math.round(args[0]), y: Math.round(args[1]), on: false });
      current.push({ x: Math.round(args[2]), y: Math.round(args[3]), on: true });
    } else if (command === 'bezierCurveTo') {
      // Noto subsets are TrueType quadratic; a cubic segment is approximated by its end point.
      current.push({ x: Math.round(args[4]), y: Math.round(args[5]), on: true });
    } else if (command === 'closePath') finish();
  }
  finish();
  return contours.filter((contour) => contour.length > 1);
}

function glyphData(commands: Array<{ command: string; args: number[] }>, bbox: { minX: number; minY: number; maxX: number; maxY: number }): Uint8Array {
  const contours = contoursOf(commands);
  if (!contours.length) return new Uint8Array(0);
  const points = contours.flat();
  const size = 10 + contours.length * 2 + 2 + points.length * 5;
  const out = new DataView(new ArrayBuffer(size + 4));
  let at = 0;
  const u16 = (value: number) => { out.setUint16(at, value); at += 2; };
  const i16 = (value: number) => { out.setInt16(at, value); at += 2; };
  i16(contours.length);
  i16(Math.round(bbox.minX)); i16(Math.round(bbox.minY)); i16(Math.round(bbox.maxX)); i16(Math.round(bbox.maxY));
  let end = -1;
  for (const contour of contours) { end += contour.length; u16(end); }
  u16(0); // no instructions
  for (const point of points) out.setUint8(at++, point.on ? 1 : 0);
  let previous = 0;
  for (const point of points) { i16(point.x - previous); previous = point.x; }
  previous = 0;
  for (const point of points) { i16(point.y - previous); previous = point.y; }
  return new Uint8Array(out.buffer, 0, Math.ceil(at / 4) * 4);
}

function cmapSubtables(map: Map<number, number>): { bmp: Uint8Array; full: Uint8Array } {
  const codes = [...map.keys()].sort((a, b) => a - b);
  const bmpCodes = codes.filter((code) => code < 0xffff);
  // Format 4: one segment per run of consecutive code points that map to consecutive glyphs, plus the final 0xFFFF segment.
  const segments: Array<{ start: number; end: number; delta: number }> = [];
  for (const code of bmpCodes) {
    const glyph = map.get(code)!;
    const last = segments[segments.length - 1];
    if (last && code === last.end + 1 && ((glyph - code) & 0xffff) === last.delta) last.end = code;
    else segments.push({ start: code, end: code, delta: (glyph - code) & 0xffff });
  }
  segments.push({ start: 0xffff, end: 0xffff, delta: 1 });
  const count = segments.length;
  const f4 = new DataView(new ArrayBuffer(16 + count * 8));
  f4.setUint16(0, 4); f4.setUint16(2, f4.byteLength); f4.setUint16(4, 0); f4.setUint16(6, count * 2);
  const log = Math.floor(Math.log2(count));
  f4.setUint16(8, 2 ** log * 2); f4.setUint16(10, log); f4.setUint16(12, count * 2 - 2 ** log * 2);
  segments.forEach((segment, i) => { f4.setUint16(14 + i * 2, segment.end); });
  f4.setUint16(14 + count * 2, 0);
  segments.forEach((segment, i) => { f4.setUint16(16 + count * 2 + i * 2, segment.start); });
  segments.forEach((segment, i) => { f4.setUint16(16 + count * 4 + i * 2, segment.delta); });
  segments.forEach((_, i) => { f4.setUint16(16 + count * 6 + i * 2, 0); });
  // Format 12 for the whole range, including emoji above U+FFFF.
  const groups: Array<{ start: number; end: number; glyph: number }> = [];
  for (const code of codes) {
    const glyph = map.get(code)!;
    const last = groups[groups.length - 1];
    if (last && code === last.end + 1 && glyph === last.glyph + (code - last.start)) last.end = code;
    else groups.push({ start: code, end: code, glyph });
  }
  const f12 = new DataView(new ArrayBuffer(16 + groups.length * 12));
  f12.setUint16(0, 12); f12.setUint32(4, f12.byteLength); f12.setUint32(8, 0); f12.setUint32(12, groups.length);
  groups.forEach((group, i) => { f12.setUint32(16 + i * 12, group.start); f12.setUint32(20 + i * 12, group.end); f12.setUint32(24 + i * 12, group.glyph); });
  return { bmp: new Uint8Array(f4.buffer), full: new Uint8Array(f12.buffer) };
}

/** The parts of fontkit's font object that are read here. */
type SubsetFont = {
  unitsPerEm: number;
  numGlyphs: number;
  characterSet: number[];
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
  ascent: number;
  descent: number;
  getGlyph(id: number): { bbox?: { minX: number; minY: number; maxX: number; maxY: number }; advanceWidth?: number; path: { commands: Parameters<typeof glyphData>[0] } };
  glyphForCodePoint(code: number): { id: number } | null;
};

/** A TrueType font with the same glyph outlines and code points as the woff2 subset. */
export function woff2ToTrueType(bytes: Uint8Array): Uint8Array {
  const font = fontkit.create(Buffer.from(bytes)) as unknown as SubsetFont;
  const upem: number = font.unitsPerEm;
  const numGlyphs: number = font.numGlyphs;
  const glyphs: Uint8Array[] = [];
  const advances: number[] = [];
  const bounds: Array<{ minX: number; minY: number; maxX: number; maxY: number }> = [];
  for (let id = 0; id < numGlyphs; id += 1) {
    const glyph = font.getGlyph(id);
    const bbox = glyph.bbox ?? { minX: 0, minY: 0, maxX: 0, maxY: 0 };
    glyphs.push(glyphData(glyph.path.commands, bbox));
    advances.push(Math.round(glyph.advanceWidth ?? 0));
    bounds.push(bbox);
  }
  const map = new Map<number, number>();
  for (const code of font.characterSet) {
    const glyph = font.glyphForCodePoint(code)?.id;
    if (glyph) map.set(code, glyph);
  }
  const cmaps = cmapSubtables(map);

  // glyf and loca (long format).
  let glyfLength = 0;
  const glyfOffsets: number[] = [];
  for (const data of glyphs) { glyfOffsets.push(glyfLength); glyfLength += Math.ceil(data.length / 4) * 4; }
  glyfOffsets.push(glyfLength);
  const glyf = new Uint8Array(glyfLength);
  glyphs.forEach((data, i) => glyf.set(data, glyfOffsets[i]));
  const loca = new DataView(new ArrayBuffer((numGlyphs + 1) * 4));
  glyfOffsets.forEach((offset, i) => loca.setUint32(i * 4, offset));

  const hmtx = new DataView(new ArrayBuffer(numGlyphs * 4));
  advances.forEach((advance, i) => { hmtx.setUint16(i * 4, advance); hmtx.setInt16(i * 4 + 2, Math.round(bounds[i].minX)); });

  const head = new DataView(new ArrayBuffer(54));
  head.setUint32(0, 0x00010000); head.setUint32(4, 0x00010000); head.setUint32(12, 0x5f0f3cf5); head.setUint16(16, 0x000b); head.setUint16(18, upem);
  head.setInt16(36, Math.round(font.bbox.minX)); head.setInt16(38, Math.round(font.bbox.minY)); head.setInt16(40, Math.round(font.bbox.maxX)); head.setInt16(42, Math.round(font.bbox.maxY));
  head.setUint16(46, 8); head.setInt16(48, 2); head.setInt16(50, 1); head.setInt16(52, 0);

  const ascent = Math.round(font.ascent ?? upem * 0.9);
  const descent = Math.round(font.descent ?? -upem * 0.25);
  const hhea = new DataView(new ArrayBuffer(36));
  hhea.setUint32(0, 0x00010000); hhea.setInt16(4, ascent); hhea.setInt16(6, descent); hhea.setUint16(10, Math.max(0, ...advances));
  hhea.setInt16(12, 0); hhea.setInt16(14, 0); hhea.setInt16(16, 0); hhea.setInt16(18, 1);
  hhea.setUint16(34, numGlyphs);

  const maxp = new DataView(new ArrayBuffer(32));
  maxp.setUint32(0, 0x00010000); maxp.setUint16(4, numGlyphs); maxp.setUint16(6, 0xffff); maxp.setUint16(8, 0xffff); maxp.setUint16(10, 0xffff); maxp.setUint16(12, 0xffff); maxp.setUint16(14, 1);

  const post = new DataView(new ArrayBuffer(32));
  post.setUint32(0, 0x00030000);
  post.setInt16(8, -100); post.setInt16(10, 50);

  const os2 = new DataView(new ArrayBuffer(96));
  os2.setUint16(0, 2); os2.setUint16(4, 400); os2.setInt16(68, ascent); os2.setInt16(70, descent); os2.setUint16(74, ascent); os2.setUint16(76, -descent);
  os2.setInt16(86, Math.round(upem * 0.5)); os2.setInt16(88, Math.round(upem * 0.7)); os2.setUint16(62, 0);

  const psName = 'SubsetFont-Regular';
  const nameBytes = new TextEncoder().encode(psName.split('').map((c) => `\u0000${c}`).join(''));
  const name = new DataView(new ArrayBuffer(18 + nameBytes.length));
  name.setUint16(2, 1); name.setUint16(4, 18); name.setUint16(6, 3); name.setUint16(8, 1); name.setUint16(10, 0x409); name.setUint16(12, 6); name.setUint16(14, nameBytes.length); name.setUint16(16, 0);
  const nameTable = new Uint8Array(name.buffer);
  nameTable.set(nameBytes, 18);

  const cmapHeader = new DataView(new ArrayBuffer(4 + 16));
  cmapHeader.setUint16(2, 2);
  cmapHeader.setUint16(4, 3); cmapHeader.setUint16(6, 1); cmapHeader.setUint32(8, 20);
  cmapHeader.setUint16(12, 3); cmapHeader.setUint16(14, 10); cmapHeader.setUint32(16, 20 + cmaps.bmp.length);
  const cmap = new Uint8Array(20 + cmaps.bmp.length + cmaps.full.length);
  cmap.set(new Uint8Array(cmapHeader.buffer), 0);
  cmap.set(cmaps.bmp, 20);
  cmap.set(cmaps.full, 20 + cmaps.bmp.length);

  const tables: Array<[string, Uint8Array]> = [
    ['OS/2', new Uint8Array(os2.buffer)], ['cmap', cmap], ['glyf', glyf], ['head', new Uint8Array(head.buffer)], ['hhea', new Uint8Array(hhea.buffer)],
    ['hmtx', new Uint8Array(hmtx.buffer)], ['loca', new Uint8Array(loca.buffer)], ['maxp', new Uint8Array(maxp.buffer)], ['name', nameTable], ['post', new Uint8Array(post.buffer)],
  ];
  tables.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const headerSize = 12 + tables.length * 16;
  let offset = headerSize;
  const records: Array<{ tag: string; offset: number; length: number; data: Uint8Array }> = [];
  for (const [tag, data] of tables) {
    records.push({ tag, offset, length: data.length, data });
    offset += Math.ceil(data.length / 4) * 4;
  }
  const out = new Uint8Array(offset);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x00010000);
  view.setUint16(4, tables.length);
  const power = 2 ** Math.floor(Math.log2(tables.length));
  view.setUint16(6, power * 16); view.setUint16(8, Math.floor(Math.log2(power))); view.setUint16(10, tables.length * 16 - power * 16);
  records.forEach((record, i) => {
    const at = 12 + i * 16;
    for (let c = 0; c < 4; c += 1) out[at + c] = record.tag.charCodeAt(c);
    view.setUint32(at + 4, 0);
    view.setUint32(at + 8, record.offset);
    view.setUint32(at + 12, record.length);
    out.set(record.data, record.offset);
  });
  return out;
}
