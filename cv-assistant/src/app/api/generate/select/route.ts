import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth-session';
import { readJsonBody, type JsonObject } from '@/lib/http/json';
import { modelRateLimit } from '@/lib/rate-limit';
import { connectToDatabase } from '@/lib/db';
import { UserModel } from '@/lib/models/User';
import { generateJsonSafe, withAiBudget } from '@/lib/ai';
import { buildExperienceRankingPrompt, getCoverLetterItems } from '@/lib/cover-letter';
import { errorCodeFor } from "@/lib/http/error";
import { notAllowed } from '@/lib/http/method';

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const auth = await getSession(req);
  if (!auth) return NextResponse.json({ error: 'Unauthorized', code: errorCodeFor(401) }, { status: 401 });
  const limited = await modelRateLimit(auth.userId, 'select', 30);
  if (limited) return limited;
  const parsedBody = await readJsonBody<JsonObject>(req, { maxBytes: 200_000 });
  if (!parsedBody.ok) return parsedBody.response;
  const { jobDescription } = parsedBody.data;
  if (!jobDescription || typeof jobDescription !== 'string' || jobDescription.length > 20_000) return NextResponse.json({ error: 'Missing jobDescription', code: errorCodeFor(400) }, { status: 400 });
  await connectToDatabase();
  const user = await UserModel.findById(auth.userId).lean();
  const profile = user?.profile;
  const items = getCoverLetterItems(profile);
  if (!items.length) {
    return NextResponse.json({ indices: [], items: [], rankings: [] });
  }

  let rankings: Array<{
    index: number;
    type: 'project' | 'experience';
    title: string;
    summary: string;
    justification: string;
  }> = [];

  try {
    const parsed = await withAiBudget(48_000, () => generateJsonSafe('hard', buildExperienceRankingPrompt(jobDescription, items), 1));
    const candidateRankings: Array<{ index?: number; justification?: string }> = Array.isArray(parsed?.rankings)
      ? parsed.rankings
      : [];
    const seen = new Set<number>();

    rankings = candidateRankings
      .map((entry) => {
        const index = typeof entry?.index === 'number' ? entry.index : Number.NaN;
        const item = items[index];
        if (!Number.isInteger(index) || !item || seen.has(index)) return null;
        seen.add(index);

        return {
          index,
          type: item.type,
          title: item.title,
          summary: item.summary,
          justification:
            typeof entry?.justification === 'string' && entry.justification.trim()
              ? entry.justification.trim()
              : `${item.title} aligns with the role based on the candidate data provided.`,
        };
      })
      .filter(
        (
          entry,
        ): entry is {
          index: number;
          type: 'project' | 'experience';
          title: string;
          summary: string;
          justification: string;
        } => Boolean(entry),
      )
      .slice(0, 6);
  } catch {
    rankings = [];
  }

  if (!rankings.length) {
    rankings = items.slice(0, 6).map((item) => ({
      index: item.index,
      type: item.type,
      title: item.title,
      summary: item.summary,
      justification: 'Fallback ranking applied because AI coaching could not confidently reorder this evidence.',
    }));
  }

  return NextResponse.json({
    indices: rankings.map((item) => item.index),
    items,
    rankings,
  });
}

export const GET = notAllowed('POST');
export const PUT = notAllowed('POST');
export const PATCH = notAllowed('POST');
export const DELETE = notAllowed('POST');
