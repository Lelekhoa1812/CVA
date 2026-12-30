// Sign-out clears every browser storage key the app writes for a person, and drafts belong to the stored account name.
// Pure checks: a fake Storage stands in for the browser, and every setItem call in src is resolved to its key.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { runSuite, type TestCase } from "./harness";

class FakeStorage {
  private data = new Map<string, string>();
  get length() { return this.data.size; }
  key(index: number) { return Array.from(this.data.keys())[index] ?? null; }
  getItem(key: string) { return this.data.has(key) ? this.data.get(key)! : null; }
  setItem(key: string, value: string) { this.data.set(key, String(value)); }
  removeItem(key: string) { this.data.delete(key); }
  keys() { return Array.from(this.data.keys()).sort(); }
}

function fakeBrowser() {
  const localStorage = new FakeStorage();
  const sessionStorage = new FakeStorage();
  (globalThis as unknown as { window: unknown }).window = { localStorage, sessionStorage };
  return { localStorage, sessionStorage };
}

// Keys written by the app, as the source writes them. Each must be cleared on sign-out, except the theme.
const APP_LOCAL_KEYS = ["cv-assistant.generate.cover-letter.v3", "cv-assistant.resume.v1", "cv-assistant:profile-updated-at", "cva:new-jobs-seen", "cv-assistant.owner"];
const APP_SESSION_KEYS = ["cv-assistant.search", "cva:shared-job", "cva:autosave:/api/jobs/1:notes"];
const KEPT_LOCAL_KEYS = ["theme", "some-other-site-key"];

const ROOT = path.join(process.cwd(), "src");
function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx)$/.test(entry.name) ? [full] : [];
  });
}

// Turns the first argument of setItem into the key it writes. Names are resolved to their declared text; a template keeps its fixed
// text up to the first value that is only known at run time.
function keyOf(argument: string, file: string, sources: Map<string, string>): string {
  const text = argument.trim();
  const literal = /^(["'`])([\s\S]*)\1$/.exec(text);
  if (literal) return fixedText(literal[2], file, sources, 0);
  const name = /^(\w+)(\(\))?$/.exec(text)?.[1];
  if (!name) throw new Error(`cannot resolve storage key ${argument} in ${file}`);
  return constantValue(name, file, sources, 0);
}

function constantValue(name: string, file: string, sources: Map<string, string>, depth: number): string {
  if (depth > 5) throw new Error(`storage key ${name} refers to itself`);
  for (const source of [sources.get(file) || "", ...sources.values()]) {
    const plain = new RegExp(`(?:const|let|var)\\s+${name}\\s*=\\s*(["'\`])([\\s\\S]*?)\\1`).exec(source);
    if (plain) return fixedText(plain[2], file, sources, depth + 1);
    const fromFunction = new RegExp(`\\b${name}\\s*=\\s*\\(\\)\\s*=>[\\s\\S]*?return\\s+(["'\`])([\\s\\S]*?)\\1`).exec(source);
    if (fromFunction) return fixedText(fromFunction[2], file, sources, depth + 1);
  }
  throw new Error(`no value found for storage key ${name} in ${file}`);
}

function fixedText(template: string, file: string, sources: Map<string, string>, depth: number): string {
  const inlined = template.replace(/\$\{(\w+)\}/g, (whole, name: string) => {
    try { return constantValue(name, file, sources, depth); } catch { return whole; }
  });
  return inlined.split("${")[0];
}

const tests: TestCase[] = [
  {
    name: "sign-out clears the app's local and session keys, including cva: and the profile marker, and keeps the theme",
    run: async () => {
      const { clearDrafts } = await import("../../src/lib/drafts");
      const { localStorage, sessionStorage } = fakeBrowser();
      for (const key of [...APP_LOCAL_KEYS, ...KEPT_LOCAL_KEYS]) localStorage.setItem(key, "x");
      for (const key of APP_SESSION_KEYS) sessionStorage.setItem(key, "x");
      clearDrafts();
      assert.deepEqual(localStorage.keys(), [...KEPT_LOCAL_KEYS].sort(), "only the theme and other sites' keys survive");
      assert.deepEqual(sessionStorage.keys(), []);
    },
  },
  {
    name: "every browser storage write in src uses a key that sign-out clears, or is the theme",
    run: async () => {
      const { isAppStorageKey } = await import("../../src/lib/browser-storage");
      const files = sourceFiles(ROOT);
      const sources = new Map(files.map((file) => [file, fs.readFileSync(file, "utf8")] as const));
      const written: string[] = [];
      for (const [file, source] of sources) {
        for (const match of source.matchAll(/\b(?:localStorage|sessionStorage)\.setItem\(\s*((?:[^,()]|\([^()]*\))+?)\s*,/g)) {
          const key = keyOf(match[1], file, sources);
          written.push(`${path.relative(ROOT, file)}: ${key}`);
          assert.ok(key === "theme" || isAppStorageKey(key), `${path.relative(ROOT, file)} writes ${key}, which sign-out does not clear`);
        }
      }
      assert.ok(written.length >= 8, `only ${written.length} storage writes found`);
    },
  },
  {
    name: "drafts belong to the stored account name: Alex and alex are different owners, so one never sees the other's drafts",
    run: async () => {
      const { clearDrafts, claimDrafts, draftOwner } = await import("../../src/lib/drafts");
      const { localStorage } = fakeBrowser();
      assert.equal(claimDrafts("Alex"), false, "a first sign-in starts clean");
      localStorage.setItem("cv-assistant.generate.cover-letter.v3", "Alex's letter");
      assert.equal(draftOwner(), "Alex", "the owner is stored as the account's name, not lower-cased");
      assert.equal(claimDrafts("Alex"), true, "the same account keeps its drafts");
      assert.equal(localStorage.getItem("cv-assistant.generate.cover-letter.v3"), "Alex's letter");
      assert.equal(claimDrafts("alex"), false, "a different account with the same letters does not own them");
      assert.equal(localStorage.getItem("cv-assistant.generate.cover-letter.v3"), null);
      clearDrafts();
    },
  },
];

runSuite("browser storage", tests);
