import type { Metadata } from "next";

export const metadata: Metadata = { title: "Auto Apply" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
