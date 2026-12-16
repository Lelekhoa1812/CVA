import { NextRequest, NextResponse } from 'next/server';
import { getAuthFromCookies } from '@/lib/auth';
import { readJsonBody, type JsonObject } from '@/lib/http/json';
import { modelRateLimit } from '@/lib/rate-limit';
import { z } from 'zod';
import { dataBlock } from '@/lib/prompt-data';
import { getModel } from '@/lib/ai';

// The model's JSON is untrusted: a wrong type (for example a numeric fontSize) crashed the PDF renderer later, so it is validated here.
const styleSchema = z.object({
  fontSize: z.string().max(10).regex(/^\d{1,2}(\.\d)?pt$/).catch('11pt'),
  useBold: z.boolean().catch(false),
  useItalic: z.boolean().catch(false),
  boldSections: z.array(z.string().max(60)).max(20).catch([]),
  italicSections: z.array(z.string().max(60)).max(20).catch([]),
  contentDensity: z.enum(['concise', 'balanced', 'detailed']).catch('balanced'),
  additionalNotes: z.string().max(500).catch(''),
});

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const auth = getAuthFromCookies(req);
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const limited = modelRateLimit(auth.userId, 'resume', 60);
  if (limited) return limited;

  const parsedBody = await readJsonBody<JsonObject>(req, { maxBytes: 200_000 });
  if (!parsedBody.ok) return parsedBody.response;
  const { userResponse } = parsedBody.data;
  if (!userResponse || typeof userResponse !== 'string' || userResponse.length > 2_000) {
    return NextResponse.json({ error: 'Invalid user response' }, { status: 400 });
  }

  const model = getModel('easy');
  const prompt = `Parse this user response about resume styling preferences and return a JSON object with these exact keys:

{
  "fontSize": "10pt", "12pt" or "xxpt",
  "useBold": true or false,
  "useItalic": true or false,
  "boldSections": ["array of section names to apply bold, use two ** for italic"],
  "italicSections": ["array of section names to apply italic, use one * for italic"],
  "contentDensity": "concise" or "balanced" or "detailed",
  "additionalNotes": "any other styling preferences mentioned"
}

IMPORTANT: If the user says "None", "none", "No", "no", or similar, use default values:
- fontSize: "11pt"
- useBold: false
- useItalic: false
- boldSections: []
- italicSections: []
- contentDensity: "balanced"
- additionalNotes: "Using default preferences"

${dataBlock("User response", userResponse, 2_000)}

Return only the JSON object, no other text.`;

  try {
    const res = await model.generateContent({ contents: [{ role: 'user', parts: [{ text: prompt }] }], signal: AbortSignal.timeout(55_000) });
    const text = res.response.text().trim();
    
    // Extract JSON from response
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return NextResponse.json({ error: 'Failed to parse style preferences' }, { status: 500 });
    }
    
    const checked = styleSchema.safeParse(JSON.parse(jsonMatch[0]));
    if (!checked.success) {
      return NextResponse.json({ error: 'Failed to parse style preferences' }, { status: 500 });
    }
    const parsed = checked.data;
    return NextResponse.json({ 
      fontSize: parsed.fontSize,
      useBold: parsed.useBold,
      useItalic: parsed.useItalic,
      boldSections: parsed.boldSections,
      italicSections: parsed.italicSections,
      contentDensity: parsed.contentDensity,
      additionalNotes: parsed.additionalNotes
    });
  } catch (error) {
    console.error('Style parser AI error:', error);
    
    // Fallback to default style preferences
    return NextResponse.json({ 
      fontSize: '11pt',
      useBold: false,
      useItalic: false,
      boldSections: [],
      italicSections: [],
      contentDensity: 'balanced',
      additionalNotes: 'Using default preferences due to API error'
    });
  }
}
