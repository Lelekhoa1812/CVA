// Motivation vs Logic:
// Motivation: every model call depended on NVIDIA NIM alone, so a NIM outage or a spent quota stopped the whole product.
// Logic: an ordered list of OpenAI-compatible providers. NVIDIA NIM is always first, FreeRouter (our own gateway) second, and the direct
// upstreams after that, for when the gateway itself is down. A provider with no key is simply absent. AI_FALLBACK_PROVIDERS sets the order of
// everything after NIM, or turns it off ("none"). Gemini is last by the owner's choice: Google may use text sent to its free tier to improve
// its products. Model choices come from a live probe on 22 December 2026; see docs/ai-layer.md.

export type ProviderId = 'nvidia' | 'freerouter' | 'gemini' | 'openrouter' | 'mistral' | 'matilda';

export type ProviderDefinition = {
  id: Exclude<ProviderId, 'nvidia'>;
  label: string;
  /** Numbered keys PREFIX_1 to PREFIX_9 are read first, then PREFIX alone. */
  keyPrefix: string;
  baseUrl: string;
  baseUrlVar?: string;
  textModels: string[];
  visionModels: string[];
  modelsVar: string;
  visionModelsVar: string;
  maxTokens: number;
  firstTokenSeconds: number;
};

export const FALLBACK_PROVIDERS: ProviderDefinition[] = [
  {
    id: 'freerouter', label: 'FreeRouter', keyPrefix: 'FREEROUTER_API_KEY', baseUrl: '', baseUrlVar: 'FREEROUTER_BASE_URL',
    // Aliases rather than fixed models: the gateway tracks which upstreams are healthy and routes inside each alias.
    textModels: ['fr-fast', 'fr-quality'], visionModels: ['fr-vision'],
    modelsVar: 'FREEROUTER_MODELS', visionModelsVar: 'FREEROUTER_VISION_MODELS', maxTokens: 32768, firstTokenSeconds: 35,
  },
  {
    id: 'mistral', label: 'Mistral', keyPrefix: 'MISTRAL_API_KEY', baseUrl: 'https://api.mistral.ai/v1',
    textModels: ['ministral-14b-2512'], visionModels: ['ministral-14b-2512'],
    modelsVar: 'MISTRAL_MODELS', visionModelsVar: 'MISTRAL_VISION_MODELS', maxTokens: 16384, firstTokenSeconds: 20,
  },
  {
    id: 'openrouter', label: 'OpenRouter', keyPrefix: 'OPEN_ROUTER_API_KEY', baseUrl: 'https://openrouter.ai/api/v1',
    textModels: ['nvidia/nemotron-3-ultra-550b-a55b:free', 'nvidia/nemotron-3.5-super-vl:free'], visionModels: ['nvidia/nemotron-3.5-super-vl:free'],
    modelsVar: 'OPEN_ROUTER_MODELS', visionModelsVar: 'OPEN_ROUTER_VISION_MODELS', maxTokens: 32768, firstTokenSeconds: 25,
  },
  {
    id: 'matilda', label: 'Matilda', keyPrefix: 'MATILDA_API_KEY', baseUrl: 'https://matilda.maincode.com/api/v1',
    textModels: ['matilda'], visionModels: [],
    modelsVar: 'MATILDA_MODELS', visionModelsVar: 'MATILDA_VISION_MODELS', maxTokens: 8192, firstTokenSeconds: 20,
  },
  {
    id: 'gemini', label: 'Google Gemini', keyPrefix: 'GEMINI_API_KEY', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    textModels: ['gemini-3.5-flash-lite'], visionModels: ['gemini-3.5-flash-lite'],
    modelsVar: 'GEMINI_MODELS', visionModelsVar: 'GEMINI_VISION_MODELS', maxTokens: 65536, firstTokenSeconds: 25,
  },
];

type Env = Record<string, string | undefined>;

export function numberedKeys(prefix: string, env: Env = process.env): string[] {
  const all = [...Array.from({ length: 9 }, (_, index) => env[`${prefix}_${index + 1}`]), env[prefix]];
  return [...new Set(all.map((key) => key?.trim()).filter((key): key is string => Boolean(key)))];
}

function csv(value: string | undefined): string[] {
  return [...new Set((value || '').split(',').map((item) => item.trim()).filter(Boolean))];
}

/** A key must never leave over plain HTTP, except to a gateway running on this machine. */
export function normaliseBaseUrl(raw: string, ensureV1 = false): string | null {
  const trimmed = raw.trim().replace(/\/+$/, '').replace(/\/chat\/completions$/, '');
  try {
    const url = new URL(trimmed);
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return null;
    return ensureV1 && !/\/v1$/.test(trimmed) ? `${trimmed}/v1` : trimmed;
  } catch {
    return null;
  }
}

export type ConfiguredProvider = {
  id: ProviderId;
  label: string;
  baseUrl: string;
  keys: string[];
  models: string[];
  maxTokens: number;
  firstTokenSeconds: number;
};

/** Fallback providers that can serve this request, in order. Reads the environment on every call, like the rest of the AI layer. */
export function configuredFallbacks(hasImages: boolean, env: Env = process.env): ConfiguredProvider[] {
  const requested = csv(env.AI_FALLBACK_PROVIDERS).map((id) => id.toLowerCase());
  const ordered = requested.length
    ? requested.map((id) => FALLBACK_PROVIDERS.find((provider) => provider.id === id)).filter((provider): provider is ProviderDefinition => Boolean(provider))
    : FALLBACK_PROVIDERS;
  return ordered.flatMap((provider) => {
    const keys = numberedKeys(provider.keyPrefix, env);
    const baseUrl = normaliseBaseUrl((provider.baseUrlVar && env[provider.baseUrlVar]) || provider.baseUrl, provider.id === 'freerouter');
    const configured = csv(env[hasImages ? provider.visionModelsVar : provider.modelsVar]);
    const models = configured.length ? configured : hasImages ? provider.visionModels : provider.textModels;
    if (!keys.length || !baseUrl || !models.length) return [];
    return [{ id: provider.id, label: provider.label, baseUrl, keys, models, maxTokens: provider.maxTokens, firstTokenSeconds: provider.firstTokenSeconds }];
  });
}
