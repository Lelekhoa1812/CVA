import type { Metadata } from "next";
import DocumentWorkspace from "@/components/documents/DocumentWorkspace";

export const metadata: Metadata = { title: "Document" };

export default async function DocumentPage({ params }: { params: Promise<{ id: string }> }) {
  return <DocumentWorkspace id={(await params).id} />;
}
