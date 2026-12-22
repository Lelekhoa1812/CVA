import type { Metadata } from "next";
import DocumentLibrary from "@/components/documents/DocumentLibrary";

export const metadata: Metadata = { title: "Documents" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/** /documents?new=resume|letter&jobTitle=&company=&leadId= opens the form with those details filled in. */
export default async function DocumentsPage({ searchParams }: Props) {
  const query = await searchParams;
  const one = (key: string, max: number) => { const value = query[key]; return (Array.isArray(value) ? value[0] : value ?? "").slice(0, max); };
  const kind = one("new", 10);
  const leadId = one("leadId", 24);
  const start = kind === "resume" || kind === "letter" ? { kind: kind as "resume" | "letter", jobTitle: one("jobTitle", 200), company: one("company", 200), leadId: /^[0-9a-f]{24}$/i.test(leadId) ? leadId : "" } : null;
  return <DocumentLibrary start={start} />;
}
