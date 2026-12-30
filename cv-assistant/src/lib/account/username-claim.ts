// Motivation vs Logic:
// Motivation: the name check and the insert were two steps, so two sign-ups that differed only by case could both pass the check.
// Logic: a claim on the lower-case name is inserted first; the unique index decides the race. The claim is released with the account, or when
// creating the account fails. Accounts made before claims existed are still caught by findAccountNamed.
import { Types } from "mongoose";
import { UserModel } from "@/lib/models/User";
import { UsernameClaimModel } from "@/lib/models/UsernameClaim";

const ABANDONED_AFTER_MS = 10 * 60_000;

/** Reserves the name for a new account id. Null when another account holds the name in any case. */
export async function claimUsername(username: string): Promise<Types.ObjectId | null> {
  await UsernameClaimModel.init();
  const key = username.toLowerCase();
  const userId = new Types.ObjectId();
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await UsernameClaimModel.create({ key, userId });
      return userId;
    } catch (error) {
      if ((error as { code?: number })?.code !== 11000) throw error;
      const holder = await UsernameClaimModel.findOne({ key }).lean();
      if (!holder || (await UserModel.exists({ _id: holder.userId }))) return null;
      // A sign-up that is still running has no account yet, so only a claim left for a long time, with no account, is treated as abandoned
      // (for example a crash between the two writes). Such a claim holds nothing and is cleared, and the name is tried once more.
      if (Date.now() - new Date(holder.createdAt).getTime() < ABANDONED_AFTER_MS) return null;
      await UsernameClaimModel.deleteOne({ key, userId: holder.userId });
    }
  }
  return null;
}

/** Gives the name back. Account deletion already does this, since a claim belongs to its account. */
export async function releaseUsername(userId: Types.ObjectId) {
  await UsernameClaimModel.deleteMany({ userId });
}
