import type { Metadata } from "next";
import ExperienceLocationInjector from "@/components/profile/ExperienceLocationInjector";

export const metadata: Metadata = { title: "Your Profile" };

export default function ProfileLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <ExperienceLocationInjector />
    </>
  );
}
