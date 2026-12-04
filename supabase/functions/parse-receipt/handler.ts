import { PROMPT_TEXT, RESPONSE_SCHEMA, resolveItems, buildRuleMap } from './catalog.js';

// モデルは古くなると新しいユーザーに提供されなくなる（gemini-2.5-flash がそうだった）。
// 変えたいときは Supabase のシークレット GEMINI_MODEL を設定すれば、コードを直さずに切り替えられる。
const DEFAULT_GEMINI_MODEL = 'gemini-3.6-flash';
// Gemini が混み合っている（503 など）ときに、代わりに使うモデル（カンマ区切りで複数可）。
// シークレット GEMINI_FALLBACK_MODELS で変えられる。空文字を設定すると、切り替えない
const DEFAULT_FALLBACK_MODELS = 'gemini-3.8-flash';
// 考える量（thinking）。考えた分も出力の料金になるので、少なめにする（費用の約半分だった）。
// シークレット GEMINI_THINKING_LEVEL で変えられる（minimal / low / medium / high）。空文字を設定すると、指定しない（モデルの標準）
const DEFAULT_THINKING_LEVEL = 'low';
const thinkingLevel = () => (Deno.env.get('GEMINI_THINKING_LEVEL') ?? DEFAULT_THINKING_LEVEL).trim().toLowerCase();
const geminiUrl = (model: string) =>
  `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

// 1 回の問い合わせの待ち時間。商品数の多いレシートに備えて長めにする
const GEMINI_TIMEOUT_MS = 120_000;
// やり直しを含めた、全体の待ち時間。Edge Function の上限（150 秒）は超えないこと
const TOTAL_BUDGET_MS = 140_000;
// 残りがこれより短ければ、やり直さない（途中で打ち切られるだけなので）
const MIN_ATTEMPT_MS = 15_000;
// 同じモデルでやり直す前に待つ時間
const RETRY_WAIT_MS = 2_000;
// 混雑・一時的な障害（やり直すと通ることがある）
const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);

/** Gemini の失敗。retryable: 時間をおく・別のモデルにすると、通る可能性がある */
class GeminiError extends Error {
  retryable: boolean;
  constructor(message: string, retryable: boolean) {
    super(message);
    this.retryable = retryable;
  }
}

/** 試すモデルの順番: いつものモデル → もう一度いつものモデル → 代わりのモデル */
const attemptPlan = () => {
  const primary = (Deno.env.get('GEMINI_MODEL') || DEFAULT_GEMINI_MODEL).trim();
  const fallbacks = (Deno.env.get('GEMINI_FALLBACK_MODELS') ?? DEFAULT_FALLBACK_MODELS)
    .split(',')
    .map((m) => m.trim())
    .filter((m) => m && m !== primary);
  return [primary, primary, ...fallbacks];
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// 圧縮後のレシート画像は 1MB 前後。大きすぎる送信は Gemini に渡す前に断る
const MAX_IMAGE_BASE64_LENGTH = 6_000_000;

// 認証は Authorization ヘッダーのトークンで行う（Cookie は使わない）ので、送信元は限定しない
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });

const fail = (status: number, code: string, message: string) => json(status, { code, message });

/**
 * ログイン確認と回数の消費を 1 回で行う。
 * ユーザーのトークンのまま DB の関数を呼ぶので、無効なトークンは DB が拒否する。
 */
const consumeQuota = async (authorization: string, apikey: string) => {
  const res = await fetch(
    `${Deno.env.get('SUPABASE_URL')}/rest/v1/rpc/consume_receipt_parse_quota`,
    {
      method: 'POST',
      headers: { Authorization: authorization, apikey, 'Content-Type': 'application/json' },
      body: '{}',
    },
  );
  if (res.status === 401 || res.status === 403) return 'unauthorized';
  if (!res.ok) {
    console.error('quota check failed', res.status);
    return 'error';
  }
  return (await res.json()) === true ? 'ok' : 'exceeded';
};

/**
 * 管理者が承認した「印字名 → 分類」の辞書（DB の list_print_name_rules）を読む。
 *  ・ユーザーのトークンのまま呼ぶ。1 分のあいだは、読んだものを使い回す（読み取りのたびに DB を読まない）
 *  ・読めなかったときは、空（ファイルの辞書と AI の答えだけで続ける。解析は止めない）
 */
let ruleCache: { at: number; map: Map<string, unknown> } | null = null;
const RULE_CACHE_MS = 60_000;
const loadRules = async (authorization: string, apikey: string) => {
  if (ruleCache && Date.now() - ruleCache.at < RULE_CACHE_MS) return ruleCache.map;
  try {
    const res = await fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/rpc/list_print_name_rules`, {
      method: 'POST',
      headers: { Authorization: authorization, apikey, 'Content-Type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      console.error('rules load failed', res.status);
      return ruleCache?.map ?? new Map();
    }
    const map = buildRuleMap(await res.json());
    ruleCache = { at: Date.now(), map };
    return map;
  } catch (error) {
    console.error('rules load failed', error instanceof Error ? error.message : 'unknown');
    return ruleCache?.map ?? new Map();
  }
};

// deno-lint-ignore no-explicit-any
const callGemini = async (
  apiKey: string,
  base64Image: string,
  model: string,
  timeoutMs: number,
  level: string = thinkingLevel(),
): Promise<any> => {
  let res: Response;
  try {
    res = await fetch(geminiUrl(model), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              { text: PROMPT_TEXT },
              { inlineData: { mimeType: 'image/jpeg', data: base64Image } },
            ],
          },
        ],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: RESPONSE_SCHEMA,
          ...(level ? { thinkingConfig: { thinkingLevel: level } } : {}),
        },
      }),
    });
  } catch (error) {
    // 時間切れ・通信の失敗は、やり直すと通ることがある
    const name = error instanceof Error ? error.name : '';
    throw new GeminiError(`Gemini request failed: ${name || 'network error'}`, true);
  }

  if (!res.ok) {
    // 原因調べ用に、Google が返したエラー文だけをログに残す（キーが含まれていたら伏せ、300文字まで）
    // JSON なら error.message、そうでなければ本文の先頭をそのまま使う
    const raw = await res.text().catch(() => '');
    let detail = raw;
    try {
      detail = String(JSON.parse(raw)?.error?.message ?? raw);
    } catch { /* JSON でない応答は、そのまま使う */ }
    detail = detail.split(apiKey).join('***').replace(/\s+/g, ' ').trim().slice(0, 300);
    // このモデルが、考える量の指定を受け付けないときは、指定なしで、もう一度（解析は止めない）
    if (res.status === 400 && level && /thinking/i.test(detail)) {
      console.error(`thinking level "${level}" was rejected (${model}) ${detail}`);
      return callGemini(apiKey, base64Image, model, timeoutMs, '');
    }
    throw new GeminiError(`Gemini API error: ${res.status} ${detail || '(説明なし)'}`, RETRYABLE_STATUS.has(res.status));
  }

  const data = await res.json();
  // 使用量の記録（数字だけ。画像・商品名・個人の情報は出さない）。どこが重いかを調べるため
  //  prompt = 入力（指示文＋カテゴリ表＋画像）、output = 答えの文字、thoughts = 考えた分（モデルによる）
  const usage = data?.usageMetadata;
  if (usage) {
    console.log(
      `receipt parse usage (${model}) level=${level || 'default'} prompt=${usage.promptTokenCount ?? '-'} output=${usage.candidatesTokenCount ?? '-'} thoughts=${usage.thoughtsTokenCount ?? '-'} total=${usage.totalTokenCount ?? '-'} imageBase64Chars=${base64Image.length}`
    );
  }
  // 考えるタイプのモデルは、要素が複数に分かれることがある。考えた過程（thought）を除いて text をつなぐ
  const parts: { text?: unknown; thought?: unknown }[] = data?.candidates?.[0]?.content?.parts ?? [];
  const text = parts
    .filter((p) => typeof p.text === 'string' && !p.thought)
    .map((p) => p.text)
    .join('');
  if (!text) {
    const reason = data?.candidates?.[0]?.finishReason ?? data?.promptFeedback?.blockReason ?? 'unknown';
    throw new GeminiError(`Gemini API returned no text (${reason})`, false);
  }
  try {
    return JSON.parse(text);
  } catch {
    // 答えが途中で切れているなど。同じ画像で、もう一度やっても同じになりやすいので、やり直さない
    throw new GeminiError('Gemini API returned invalid JSON', false);
  }
};

/**
 * Gemini に問い合わせる。混み合っている・一時的な障害のときは、少し待ってやり直し、
 * それでもだめなら代わりのモデルで試す（全体で TOTAL_BUDGET_MS まで）。
 * 最後の失敗を投げる（retryable が true なら、混雑が原因）
 */
const parseWithRetry = async (apiKey: string, base64Image: string) => {
  const deadline = Date.now() + TOTAL_BUDGET_MS;
  const plan = attemptPlan();
  let lastError: GeminiError = new GeminiError('Gemini was not called', true);

  for (let i = 0; i < plan.length; i++) {
    const model = plan[i];
    if (i > 0 && model === plan[i - 1]) await sleep(RETRY_WAIT_MS);
    const remaining = deadline - Date.now();
    if (remaining < MIN_ATTEMPT_MS) break;
    try {
      return await callGemini(apiKey, base64Image, model, Math.min(GEMINI_TIMEOUT_MS, remaining - 3_000));
    } catch (error) {
      lastError = error instanceof GeminiError ? error : new GeminiError('unknown', false);
      // 画像やキーはログに出さない
      console.error(`receipt parse attempt ${i + 1}/${plan.length} failed (${model})`, lastError.message);
      if (!lastError.retryable) break;
    }
  }
  throw lastError;
};

export const handleRequest = async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  if (req.method !== 'POST') return fail(405, 'method_not_allowed', 'POST で送信してください。');

  const authorization = req.headers.get('Authorization');
  const apikey = Deno.env.get('SUPABASE_ANON_KEY') ?? req.headers.get('apikey');
  if (!authorization || !apikey) {
    return fail(401, 'unauthorized', 'ログインし直してください。');
  }

  const body = await req.json().catch(() => null);
  const image = typeof body?.image === 'string'
    ? body.image.replace(/^data:image\/\w+;base64,/, '')
    : '';
  if (!image || !/^[A-Za-z0-9+/]+={0,2}$/.test(image)) {
    return fail(400, 'invalid_image', '画像を読み取れませんでした。');
  }
  if (image.length > MAX_IMAGE_BASE64_LENGTH) {
    return fail(413, 'image_too_large', '画像が大きすぎます。');
  }

  const geminiKey = Deno.env.get('GEMINI_API_KEY');
  if (!geminiKey) {
    console.error('GEMINI_API_KEY is not set');
    return fail(500, 'server_error', 'レシートの解析に失敗しました。');
  }

  const quota = await consumeQuota(authorization, apikey);
  if (quota === 'unauthorized') return fail(401, 'unauthorized', 'ログインし直してください。');
  if (quota === 'exceeded') {
    return fail(429, 'quota_exceeded', '本日の解析回数の上限に達しました。明日またお試しください。');
  }
  if (quota === 'error') return fail(500, 'server_error', 'レシートの解析に失敗しました。');

  try {
    const [parsed, rules] = await Promise.all([parseWithRetry(geminiKey, image), loadRules(authorization, apikey)]);
    return json(200, { data: resolveItems(parsed, rules) });
  } catch (error) {
    // 画像やキーはログに出さない
    console.error('receipt parse failed', error instanceof Error ? error.message : 'unknown');
    if (error instanceof GeminiError && error.retryable) {
      return fail(
        503,
        'ai_busy',
        'AI が混み合っていて、解析できませんでした。少し時間をおいて、もう一度お試しください。',
      );
    }
    return fail(502, 'parse_failed', 'レシートの解析に失敗しました。もう一度お試しください。');
  }
};
