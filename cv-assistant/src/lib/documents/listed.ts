import { rememberMissingLines } from "./content";
import type { ContentDoc, FactSnapshot } from "./types";

export type ListedLine = { what: string; reason: "space" | "relevance" | "asked" };

/** The lines a version lists as left out. Stored on the version when it is written, so a version list never has to read its content. */
export function listedLines(content: ContentDoc, facts: FactSnapshot | null | undefined): ListedLine[] {
  const remembered = facts ? rememberMissingLines(content, facts) : content;
  return (remembered.omitted ?? []).flatMap((item) => item.what && (item.reason === "space" || item.reason === "relevance" || item.reason === "asked") ? [{ what: item.what, reason: item.reason }] : []);
}
