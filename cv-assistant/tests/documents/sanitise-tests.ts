import assert from "node:assert/strict";
import { sanitiseCss, sanitiseHtml } from "../../src/lib/documents/sanitise";
import { LETTER_LAYOUT, RESUME_LAYOUT, SEEDS, sectionBlock } from "../../src/lib/documents/templates";
import { SECTION_IDS } from "../../src/lib/documents/types";
import { runSuite } from "./harness";

const HOSTILE_CSS = [
  `@import "https://evil.example/x.css";`, `.name{background:url(https://evil.example/a.png)}`, `.name{background:u\\72l(https://evil.example/a)}`, `.name{background:\\75\\72\\6c(//evil.example)}`,
  `@font-face{font-family:x;src:url(data:font/woff2;base64,AA)}`, `.name{width:expression(alert(1))}`, `.name{background:image-set("https://evil.example/a.png" 1x)}`, `</style><script>alert(1)</script>`, `.a{color:red}</style><img src=x onerror=alert(1)>`,
  `.name{behavior:url(x.htc)}`, `.name{background-image:-webkit-image-set(url(x) 1x)}`, `.name::after{content:"CEO of Google"}`, `.name::after{content:attr(class)}`, `.x{background:URL(//evil)}`, `.x{background:url/**/(//evil)}`, `.x{list-style:url("//evil")}`,
];
const HOSTILE_HTML = [
  `<main><script>alert(1)</script></main>`, `<main><img src=x onerror=alert(1)></main>`, `<main><iframe src="https://evil.example"></iframe></main>`, `<main><svg onload=alert(1)></svg></main>`, `<main><p onclick="x()" data-bind="name"></p></main>`,
  `<main><meta http-equiv="refresh" content="0;url=https://evil.example"></main>`, `<main><link rel=stylesheet href=//evil></main>`, `<main><style>*{}</style></main>`, `<main><object data=x></object></main>`, `<main><form action=//evil><input></form></main>`, `<main><base href=//evil></main>`, `<main><math><mtext></mtext></math></main>`,
];

void runSuite("sanitiser", [
  { name: "hostile stylesheets are thrown away whole", run: () => {
    for (const css of HOSTILE_CSS) { const result = sanitiseCss(`.label{color:#123456}\n${css}`); assert.equal(result.css, "", css); assert.equal(result.hostile, true, css); }
  } },
  { name: "hostile layouts are thrown away whole", run: () => {
    for (const html of HOSTILE_HTML) { const result = sanitiseHtml(html); assert.equal(result.html, "", html); assert.equal(result.hostile, true, html); }
  } },
  { name: "harmless but unsuitable styles are dropped and the rest is kept", run: () => {
    const { css, hostile, dropped } = sanitiseCss(`
      @page{margin:0} .label{color:#123456;position:absolute;overflow:hidden;opacity:0;font-size:1.2em} *{display:none} .main{order:2;flex-direction:row-reverse}
      .name{letter-spacing:.3em;display:none;visibility:hidden;margin-left:-20px;transform:scale(0);float:left} .org{letter-spacing:4px} body{font-family:Georgia, serif} .title{font-family:"Comic Sans MS"}
      .x{color:red !important} .dates{color:transparent} [onclick]{color:red} .bad{color:notacolour} .y{--accent:red;width:var(--unknown)} .contact li::before{content:"\\2022"}`);
    assert.equal(hostile, false);
    assert.match(css, /\.label\{color:#123456;font-size:1\.2em\}/);
    assert.match(css, /letter-spacing:0\.08em/);
    assert.match(css, /\.page\{font-family:"Gelasio"/);
    assert.match(css, /content:"•"/);
    assert.doesNotMatch(css, /position|overflow|opacity|display:none|order|reverse|visibility|-20px|transform|float|4px|Comic|!important|transparent|onclick|notacolour|--accent:|--unknown|@page/);
    assert.ok(dropped.length >= 15);
  } },
  { name: "colour text in the accent uses the readable version", run: () => assert.match(sanitiseCss(".title{color:var(--accent)}").css, /color:var\(--accent-text\)/) },
  { name: "layouts may not carry words of their own", run: () => {
    const { html, dropped } = sanitiseHtml(`<main class="page"><h1 data-bind="name">Award-winning CEO</h1><p style="color:red" id="x" data-bind="evil">2026</p><span>•</span></main>`);
    assert.doesNotMatch(html, /Award|2026|style=|id=|evil/);
    assert.match(html, /•/);
    assert.ok(dropped.length >= 4);
  } },
  { name: "oversized and unreadable input is refused", run: () => {
    assert.equal(sanitiseCss(`.a{color:red}`.repeat(5_000)).css, "");
    assert.equal(sanitiseHtml("<div>".repeat(20_000)).html, "");
    assert.equal(sanitiseCss("}}}{{{").css, "");
    const deep = sanitiseHtml(`<main>${"<div>".repeat(60)}${"</div>".repeat(60)}</main>`);
    assert.ok((deep.html.match(/<div>/g) ?? []).length < 25);
  } },
  { name: "our own designs obey the same rules, apart from marker text", run: () => {
    for (const seed of SEEDS) {
      const { css, hostile, dropped } = sanitiseCss(seed.css);
      assert.equal(hostile, false, seed.id);
      assert.ok(css.length > 100);
      assert.deepEqual(dropped.filter((item) => !/list-style|margin/.test(item.what)), [], seed.id);
    }
    for (const html of [RESUME_LAYOUT, LETTER_LAYOUT, ...SECTION_IDS.flatMap((id) => [sectionBlock(id), sectionBlock(id, "dates-first")])]) assert.deepEqual(sanitiseHtml(html).dropped, []);
  } },
]);
