import { connectToDatabase } from "@/lib/db";
import { AutoApplyMemoryModel } from "@/lib/models/AutoApplyMemory";
import { UserModel, type Profile } from "@/lib/models/User";
import type { ApplicantPreferences, MemoryEntry } from "./questions";

export async function loadUserContext(userId: string) {
  await connectToDatabase();
  const user = await UserModel.findById(userId).select("profile autoApplyPreferences").lean();
  const profile = (user?.profile || null) as Partial<Profile> | null;
  const storedPreferences = (user?.autoApplyPreferences || {}) as Partial<ApplicantPreferences>;
  const memories = await AutoApplyMemoryModel.find({ userId, scope: "reusable_profile" }).lean();
  const memory: MemoryEntry[] = memories.map((entry) => ({ questionPattern: entry.questionPattern, answer: entry.answer }));
  return { profile, storedPreferences, memory };
}
