// Experimental synthetic probe only; it is not a PDF validator or a publication gate.
/* eslint-disable @typescript-eslint/no-require-imports -- This standalone probe uses the project's CommonJS TypeScript loader. */
const assert = require('node:assert/strict');
const { mkdirSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { deflateSync } = require('node:zlib');
const { PDFDocument, PDFName, PDFNumber, PDFArray, PDFDict, PDFRef, decodePDFRawStream } = require('pdf-lib');
const { getDocument } = require('pdfjs-dist/legacy/build/pdf.mjs');
const { withChromium } = require('../src/lib/documents/browser');
const n = (value) => PDFName.of(value);

async function inspect(bytes) {
  const raw = await PDFDocument.load(bytes);
  const c = raw.context;
  const root = c.lookup(raw.catalog.get(n('StructTreeRoot')), PDFDict);
  const tree = c.lookup(root.get(n('ParentTree')), PDFDict);
  const parents = new Map();
  const seenTreeNodes = new Set();
  const seenKeys = new Set();
  let entries = 0;
  let parentReferences = 0;
  function indexParentTree(node, depth = 0) {
    assert.ok(depth < 32 && seenTreeNodes.size < 10000, 'parent tree bounds exceeded');
    assert.ok(node instanceof PDFDict && !seenTreeNodes.has(node), 'invalid or reused parent tree node');
    seenTreeNodes.add(node);
    const hasNums = node.has(n('Nums'));
    const hasKids = node.has(n('Kids'));
    assert.notEqual(hasNums, hasKids, 'parent tree needs either Nums or Kids');
    if (hasKids) {
      const kids = c.lookup(node.get(n('Kids')), PDFArray);
      assert.ok(kids.size() > 0 && kids.size() <= 10000, 'invalid parent tree children');
      for (let i = 0; i < kids.size(); i += 1) indexParentTree(c.lookup(kids.get(i)), depth + 1);
      return;
    }
    const nums = c.lookup(node.get(n('Nums')), PDFArray);
    assert.equal(nums.size() % 2, 0, 'odd parent tree entries');
    entries += nums.size() / 2;
    assert.ok(entries <= 10000, 'parent tree entry bound exceeded');
    for (let i = 0; i < nums.size(); i += 2) {
      const key = c.lookup(nums.get(i), PDFNumber).asNumber();
      assert.ok(Number.isSafeInteger(key) && key >= 0 && !seenKeys.has(key), 'invalid or duplicate parent tree key');
      seenKeys.add(key);
      const value = c.lookup(nums.get(i + 1));
      if (value instanceof PDFDict) continue; // Annotation entries are dictionaries.
      assert.ok(value instanceof PDFArray && value.size() <= 10000, 'invalid page parent entry');
      parentReferences += value.size();
      assert.ok(parentReferences <= 100000, 'parent reference bound exceeded');
      for (let j = 0; j < value.size(); j += 1) parents.set(`${key}:${j}`, String(value.get(j)));
    }
  }
  indexParentTree(tree);
  const ancestors = new Map();
  const visited = new Set();
  let structureNodes = 0;
  function index(value, nearest = null, depth = 0) {
    if (!value) return;
    structureNodes += 1;
    assert.ok(depth < 100 && structureNodes <= 10000, 'structure bounds exceeded');
    if (value instanceof PDFRef) {
      const ref = String(value);
      assert.ok(!visited.has(ref), 'reused or cyclic structure reference');
      visited.add(ref);
    }
    const node = c.lookup(value);
    if (node instanceof PDFArray) { for (let i = 0; i < node.size(); i += 1) index(node.get(i), nearest, depth + 1); return; }
    if (!(node instanceof PDFDict)) return;
    if (String(node.get(n('S'))) === '/LI') {
      assert.ok(value instanceof PDFRef, 'direct list item unsupported');
      nearest = String(value);
    }
    if (value instanceof PDFRef) ancestors.set(String(value), nearest);
    index(node.get(n('K')), nearest, depth + 1);
  }
  index(root.get(n('K')));
  const task = getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 });
  const pdf = await task.promise;
  const leaves = new Map();
  try {
    for (let p = 1; p <= pdf.numPages; p += 1) {
      const page = await pdf.getPage(p);
      const key = String(raw.getPage(p - 1).node.get(n('StructParents')));
      const content = await page.getTextContent({ includeMarkedContent: true });
      const stack = [];
      for (const item of content.items) {
        if (item.type === 'beginMarkedContentProps') {
          assert.equal(stack.length, 0, 'nested marked content unsupported');
          const match = item.id?.match(/mc(\d+)$/);
          assert.ok(match, 'unsupported marked-content ID');
          const parent = parents.get(`${key}:${Number(match[1])}`);
          assert.ok(parent && ancestors.has(parent), 'unmapped marked-content owner');
          stack.push({ ref: ancestors.get(parent), text: '' });
        } else if (item.type === 'beginMarkedContent') {
          assert.equal(stack.length, 0, 'nested marked content unsupported');
          stack.push({ ref: null, text: '' });
        } else if (item.type === 'endMarkedContent') {
          const current = stack.pop();
          assert.ok(current, 'unbalanced marked content');
          if (current.ref && current.text.trim()) {
            const fragments = leaves.get(current.ref) ?? [];
            fragments.push({ page: p, text: current.text.replace(/\s+/gu, ' ').trim() });
            leaves.set(current.ref, fragments);
          }
        } else if ('str' in item && stack.length) {
          stack[stack.length - 1].text += item.str + (item.hasEOL ? ' ' : '');
        }
      }
      assert.equal(stack.length, 0, 'unbalanced marked content');
      page.cleanup();
    }
  } finally { await task.destroy(); }
  return [...leaves].map(([ref, fragments]) => ({ ref, fragments }));
}

const css = '@page{size:A4;margin:18mm}body{font:12pt Arial}li{margin:3mm 0}.cut{break-before:page}';
const fixture = `<!doctype html><style>${css}</style><ul>
<li><span>Amber first anchor</span><div class="cut">continued longer item after the page break</div></li>
<li>Amber first anchor</li><li>Birch second anchor</li><li>Birch second anchor</li>
</ul><p><a href="https://example.invalid">synthetic link</a></p>`;
(async () => {
  const output = process.argv[2];
  if (!output) throw new Error('Pass a scratch output directory for the synthetic PDF.');
  mkdirSync(output, { recursive: true });
  await withChromium('A4', undefined, async (session) => {
    const { pdf } = await session.print(fixture);
    writeFileSync(join(output, 'tagged-flow.pdf'), pdf);
    const leaves = await inspect(pdf);
    const text = (leaf) => leaf.fragments.map((fragment) => fragment.text).join(' ').replace(/\s+/gu, ' ').trim();
    const longer = leaves.filter((leaf) => text(leaf).includes('Amber first anchor') && text(leaf).includes('continued longer item'));
    const shorter = leaves.filter((leaf) => text(leaf) === 'Amber first anchor');
    const duplicates = leaves.filter((leaf) => text(leaf) === 'Birch second anchor');
    assert.equal(longer.length, 1, 'split fragments share one logical item');
    assert.deepEqual([...new Set(longer[0].fragments.map((fragment) => fragment.page))], [1, 2]);
    assert.equal(shorter.length, 1, 'short item remains distinct from prefix collision');
    assert.equal(duplicates.length, 2, 'duplicate text has distinct logical item references');
    assert.notEqual(duplicates[0].ref, duplicates[1].ref);
    console.log(JSON.stringify({ logicalItems: leaves.length, splitPages: [1, 2], shortItems: shorter.length, duplicateItems: duplicates.length }));
    const withNestedScope = await PDFDocument.load(pdf);
    const page = withNestedScope.getPages()[0];
    const stream = withNestedScope.context.lookup(page.node.get(n('Contents')));
    const operators = Buffer.from(decodePDFRawStream(stream).decode()).toString();
    const start = '/NonStruct <</MCID 1 >>BDC\nBT';
    const end = 'ET\nQ\nQ\nEMC';
    assert.ok(operators.includes(start) && operators.includes(end), 'expected fixture operators');
    const nestedOperators = operators.replace(start, `${start}\n/Span BMC`).replace(end, 'ET\nEMC\nQ\nQ\nEMC');
    stream.contents = deflateSync(Buffer.from(nestedOperators));
    const nestedScopePdf = await withNestedScope.save({ useObjectStreams: false });
    writeFileSync(join(output, 'nested-marked-content.pdf'), nestedScopePdf);
    const extraction = getDocument({ data: new Uint8Array(nestedScopePdf), isEvalSupported: false, verbosity: 0 });
    const extractedPdf = await extraction.promise;
    try {
      const items = (await (await extractedPdf.getPage(1)).getTextContent()).items;
      assert.ok(items.some((item) => 'str' in item && item.str.includes('Amber first anchor')), 'nested text remains extractable');
    } finally { await extraction.destroy(); }
    await assert.rejects(inspect(nestedScopePdf), /nested marked content unsupported/);
    console.log(JSON.stringify({ nestedMarkedContent: 'rejected' }));
    const altered = await PDFDocument.load(pdf);
    const context = altered.context;
    const root = context.lookup(altered.catalog.get(n('StructTreeRoot')), PDFDict);
    const tree = context.lookup(root.get(n('ParentTree')), PDFDict);
    const nums = context.lookup(tree.get(n('Nums')), PDFArray);
    const limits = context.obj([nums.get(0), nums.get(nums.size() - 2)]);
    const child = context.obj({ Nums: nums, Limits: limits });
    tree.delete(n('Nums'));
    tree.set(n('Kids'), context.obj([context.register(child)]));
    const nestedPdf = await altered.save();
    writeFileSync(join(output, 'nested-parent-tree.pdf'), nestedPdf);
    const nestedLeaves = await inspect(nestedPdf);
    const canonical = (items) => items.map((leaf) => leaf.fragments).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    assert.deepEqual(canonical(nestedLeaves), canonical(leaves), 'nested parent tree preserves logical fragments');
    console.log(JSON.stringify({ nestedParentTree: 'equivalent', logicalItems: nestedLeaves.length }));
    const secondChild = context.register(context.obj({ Nums: nums, Limits: limits }));
    tree.set(n('Kids'), context.obj([context.register(child), secondChild]));
    await assert.rejects(inspect(await altered.save()), /invalid or duplicate parent tree key/);
    tree.set(n('Kids'), context.obj([root.get(n('ParentTree'))]));
    await assert.rejects(inspect(await altered.save()), /invalid or reused parent tree node/);
    let deepChild = context.register(child);
    for (let i = 0; i < 32; i += 1) deepChild = context.register(context.obj({ Kids: context.obj([deepChild]) }));
    tree.set(n('Kids'), context.obj([deepChild]));
    await assert.rejects(inspect(await altered.save()), /parent tree bounds exceeded/);
    tree.set(n('Kids'), context.obj([context.register(child)]));
    const documentNode = context.lookup(root.get(n('K')), PDFDict);
    documentNode.set(n('K'), context.obj(Array.from({ length: 10001 }, () => 0)));
    await assert.rejects(inspect(await altered.save()), /structure bounds exceeded/);
    console.log(JSON.stringify({ duplicateParentKeys: 'rejected', cyclicParentTree: 'rejected', deepParentTree: 'rejected', wideStructure: 'rejected' }));
    const sentence = 'One continued sentence with ordinary text that wraps across the printed page. ';
    const natural = `<!doctype html><style>@page{size:A4;margin:20mm}body{font:12pt Arial}li{break-inside:auto}</style><ul><li>${sentence.repeat(120)}Final phrase at the end of this same bullet.</li><li>Second bullet.</li></ul>`;
    const printed = await session.print(natural);
    writeFileSync(join(output, 'natural-split.pdf'), printed.pdf);
    const naturalLeaves = await inspect(printed.pdf);
    const continued = naturalLeaves.filter((leaf) => text(leaf).includes('Final phrase at the end of this same bullet.'));
    assert.equal(continued.length, 1);
    assert.equal(text(continued[0]), `${sentence.repeat(120)}Final phrase at the end of this same bullet.`);
    assert.deepEqual([...new Set(continued[0].fragments.map((fragment) => fragment.page))], [1, 2, 3]);
    assert.equal(naturalLeaves.filter((leaf) => text(leaf) === 'Second bullet.').length, 1);
    console.log(JSON.stringify({ naturalLogicalItems: naturalLeaves.length, splitPages: [1, 2, 3] }));
  });
  if (process.argv.includes('--renderer')) {
    const { startingDesign } = require('../src/lib/documents/agent');
    const { blocksFor } = require('../src/lib/documents/bind');
    const { buildSnapshot, verbatimContent } = require('../src/lib/documents/facts');
    const { completeLayout, readLayout } = require('../src/lib/documents/layout');
    const { readPdf } = require('../src/lib/documents/pdf-read');
    const { renderDesigned } = require('../src/lib/documents/render');
    const { seedDesign } = require('../src/lib/documents/templates');
    const { LONG } = require('../tests/documents/people');
    const facts = buildSnapshot(LONG);
    const content = verbatimContent('resume', facts);
    const anchors = content.experience.flatMap((entry) => entry.bullets.map((bullet) => bullet.text));
    const normalize = (text) => text.normalize('NFKC').replace(/\s+/gu, ' ').trim();
    assert.equal(new Set(anchors.map(normalize)).size, anchors.length, 'fixture anchors must be unique');
    const altered = structuredClone(content);
    [altered.experience[0].bullets[0], altered.experience[0].bullets[1]] = [altered.experience[0].bullets[1], altered.experience[0].bullets[0]];
    const base = startingDesign('resume', 'ledger');
    const typed = { ...base, layout: completeLayout(readLayout({ rows: [{ columns: [{ width: 54, blocks: ['skills', 'education'] }, { blocks: ['name', 'headline', 'experience'] }] }] }).layout, 'resume', blocksFor(content, facts)) };
    for (const [label, design] of [['typed', typed], ['legacy', seedDesign('atrium')]]) {
      for (const [caseName, actual] of [['valid', content], ['reversed', altered]]) {
        const rendered = await renderDesigned({ design, content: actual, facts, maxPages: null });
        writeFileSync(join(output, `${label}-${caseName}-resume.pdf`), rendered.pdf);
        assert.equal(rendered.checks.passed, true, `${label} ${caseName}: renderer checks`);
        const pages = (await readPdf(rendered.pdf)).pageCount;
        assert.ok(pages > 1, 'fixture should span pages');
        const leaves = await inspect(rendered.pdf);
        const extracted = leaves.map((leaf) => normalize(leaf.fragments.map((fragment) => fragment.text).join(' ')));
        for (const anchor of anchors) assert.equal(extracted.filter((text) => text === normalize(anchor)).length, 1, `${label} ${caseName}: expected one exact experience bullet`);
        const first = extracted.indexOf(normalize(anchors[0]));
        const second = extracted.indexOf(normalize(anchors[1]));
        assert.equal(first < second, caseName === 'valid', `${label} ${caseName}: first two bullet order`);
        console.log(JSON.stringify({ renderer: label, caseName, pages, expectedBullets: anchors.length, uniqueExactMatches: anchors.length, logicalItems: leaves.length }));
      }
    }
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
