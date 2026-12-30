"use client";
import Link from "next/link";
import { useState, type FormEvent, type ReactNode } from "react";
import { EMPTY_OFFER, superRateFromText, type Offer } from "@/lib/jobs/offer";

type NumberKey = "salary" | "superRate" | "bonus" | "extras" | "leaveDays" | "hours";
const FIELDS: Array<[NumberKey, string, number, number]> = [
  ["salary", "Yearly salary ($)", 0, 5_000_000], ["superRate", "Super rate (%)", 0, 40], ["bonus", "Expected bonus a year ($)", 0, 5_000_000],
  ["extras", "Other benefits a year ($)", 0, 5_000_000], ["leaveDays", "Annual leave (days)", 0, 120], ["hours", "Hours a week", 1, 100],
];

export default function OfferForm({ offer, disabled, onSave, note }: { offer: Offer | null; disabled: boolean; onSave: (offer: Offer) => void; note: ReactNode }) {
  const start = offer || EMPTY_OFFER;
  const [text, setText] = useState<Record<NumberKey, string>>(() => Object.fromEntries(FIELDS.map(([key]) => [key, offer || EMPTY_OFFER[key] ? String(start[key]) : ""])) as Record<NumberKey, string>);
  const [includesSuper, setIncludesSuper] = useState(start.includesSuper);
  const [words, setWords] = useState(start.note);
  const [problem, setProblem] = useState("");
  function save(event: FormEvent) {
    event.preventDefault();
    const superRate = superRateFromText(text.superRate);
    if (superRate === null) {
      setProblem("Enter the super rate as a number from 0 to 40, or leave it blank for the 12% compulsory rate.");
      return;
    }
    setProblem("");
    const numbers = Object.fromEntries(FIELDS.map(([key]) => [key, Number(text[key]) || 0])) as Record<NumberKey, number>;
    onSave({ ...numbers, superRate, hours: numbers.hours || EMPTY_OFFER.hours, includesSuper, note: words.trim() });
  }
  return (
    <form className="panel space-y-3 p-4" onSubmit={save}>
      <h2 className="text-sm font-semibold">The offer</h2>
      {FIELDS.map(([key, label, min, max]) => (
        <label key={key} className="field"><span>{label}</span><input type="number" inputMode="decimal" min={min} max={max} step="any" required={key === "salary"} className="input-premium" value={text[key]} onChange={(event) => setText((current) => ({ ...current, [key]: event.target.value }))} /></label>
      ))}
      <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4" checked={includesSuper} onChange={(event) => setIncludesSuper(event.target.checked)} /> The salary includes super</label>
      <label className="field"><span>Other terms</span><textarea className="textarea-premium !min-h-24" maxLength={1000} value={words} onChange={(event) => setWords(event.target.value)} /></label>
      {problem && <p role="alert" className="text-sm text-red-600">{problem}</p>}
      <button className="button-primary w-full" disabled={disabled}>Save offer</button>
      {note}
      <Link href="/jobs/offers" className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline underline-offset-4">Compare offers</Link>
    </form>
  );
}
