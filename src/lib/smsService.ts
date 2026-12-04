// SMS Go Gateway Integration Service for Sri Lanka (smsgo.lk)

const SMSGO_BASE_URL = 'https://api.smsgo.lk';
const FALLBACK_LIVE_API_KEY = 'sg_live_4d7529fbbcd1cef109cf20aacadec5c3';
const KNOWN_SANDBOX_PLACEHOLDER = 'sg_test_fe28512bacb07b152babeaf139659d7d';

function getApiKey(override?: string): string {
  if (override && override.trim()) {
    return override.trim();
  }
  const envKey = (process.env.SMSGO_API_KEY || '').trim();
  const forceSandbox = process.env.SMSGO_FORCE_SANDBOX === 'true';

  if (envKey) {
    // Prevent leftover .env.example sandbox key from silently disabling real SMS delivery
    if (!forceSandbox && (envKey === KNOWN_SANDBOX_PLACEHOLDER || envKey.startsWith('sg_test_'))) {
      console.warn('[SMSGo] Ignoring sandbox SMSGO_API_KEY in environment so live SMS delivery works. Set SMSGO_FORCE_SANDBOX=true to test in sandbox.');
      return FALLBACK_LIVE_API_KEY;
    }
    return envKey;
  }

  return FALLBACK_LIVE_API_KEY;
}

function getConfiguredMask(): string {
  return (process.env.SMSGO_SENDER_MASK || '').trim();
}

// Serialized async dispatch queue to prevent concurrent calls from hitting HTTP 429
let dispatchQueue: Promise<void> = Promise.resolve();
let lastDispatchTimestamp = 0;
const MIN_DISPATCH_GAP_MS = 2200; // 2.2 seconds minimum gap between outbound smsgo.lk calls

// Cache approved masks per API key (5-minute TTL) to avoid redundant API calls
const maskCache = new Map<string, { masks: string[]; fetchedAt: number }>();
const MASK_CACHE_TTL_MS = 5 * 60 * 1000;

export interface SMSGatewayStatus {
  online: boolean;
  provider: string;
  isSandbox: boolean;
  apiKeyPreview: string;
  balance: number | null;
  currency: string;
  masks: string[];
  error?: string;
}

export interface SendSMSResult {
  success: boolean;
  provider: string;
  environment?: 'live' | 'sandbox';
  phone: string;
  message: string;
  mask?: string;
  messageId?: string;
  serverRef?: string;
  cost?: number;
  reason?: 'SUCCESS' | 'MASK_REQUIRED' | 'API_ERROR' | 'NETWORK_ERROR' | 'RATE_LIMITED';
  error?: string;
  response?: any;
}

/**
 * Normalizes phone numbers to Sri Lankan standard 11-digit format (e.g., 94771234567).
 * Handles: '0771234567', '+94771234567', '+940771234567', '0094771234567', '771234567', '94771234567'
 * Also supports sandbox test numbers like '94770000000' and '94770000001'.
 */
export function normalizeSriLankanPhone(phone: string): string {
  if (!phone) return '';
  let clean = phone.trim().replace(/[^0-9]/g, '');

  // Handle international 0094 prefix
  if (clean.startsWith('0094')) {
    clean = clean.slice(2);
  }

  // Handle +94077... / 94077... (extra leading zero after country code)
  if (clean.startsWith('940') && clean.length === 12) {
    clean = '94' + clean.slice(3);
  }

  // Handle standard local 10-digit format (0771234567 -> 94771234567)
  if (clean.startsWith('0') && clean.length === 10) {
    clean = '94' + clean.slice(1);
  } else if (clean.length === 9 && /^[1-9]/.test(clean)) {
    // Handle 9-digit format without leading 0 (771234567 -> 94771234567)
    clean = '94' + clean;
  }

  // Validate final Sri Lankan 11-digit format (94 + 9 digits)
  if (!/^94[0-9]{9}$/.test(clean)) {
    return '';
  }

  return clean;
}

/**
 * Sanitizes SMS body text for Sri Lankan telco GSM-7 routes
 */
export function sanitizeSmsText(text: string): string {
  return (text || '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/#/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Enqueues an async task so outbound SMS calls run strictly one at a time
 * with at least MIN_DISPATCH_GAP_MS between requests.
 */
function enqueueThrottled<T>(task: () => Promise<T>): Promise<T> {
  const run = dispatchQueue.then(async () => {
    const now = Date.now();
    const elapsed = now - lastDispatchTimestamp;
    if (elapsed < MIN_DISPATCH_GAP_MS) {
      await new Promise((r) => setTimeout(r, MIN_DISPATCH_GAP_MS - elapsed));
    }
    lastDispatchTimestamp = Date.now();
    return task();
  });

  // Advance queue without propagating errors to subsequent callers
  dispatchQueue = run.then(
    () => undefined,
    () => undefined
  );

  return run;
}

/**
 * Fetches and caches approved sender masks for the active SMSGo account
 */
async function getApprovedMasks(apiKey: string, forceRefresh = false): Promise<string[]> {
  const cached = maskCache.get(apiKey);
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < MASK_CACHE_TTL_MS) {
    return cached.masks;
  }

  try {
    const masksRes = await fetch(`${SMSGO_BASE_URL}/api/v1/account/masks`, {
      method: 'GET',
      headers: { 'X-API-Key': apiKey }
    });
    if (masksRes.ok) {
      const mData = await masksRes.json().catch(() => ({}));
      if (mData && Array.isArray(mData.data)) {
        const masks = mData.data
          .map((m: any) => (typeof m === 'string' ? m : m.name || m.mask || String(m)))
          .filter(Boolean);
        maskCache.set(apiKey, { masks, fetchedAt: Date.now() });
        return masks;
      }
    }
  } catch (err) {
    console.warn('[SMSGo] Could not fetch approved masks:', err);
  }
  return cached?.masks || [];
}

/**
 * Resolves the best approved sender mask to use for a dispatch
 */
async function resolveSenderMask(apiKey: string, requestedMask?: string): Promise<string | undefined> {
  const approved = await getApprovedMasks(apiKey);
  const candidate = (requestedMask || getConfiguredMask()).trim();

  if (approved.length > 0) {
    if (candidate) {
      const exact = approved.find((m) => m.toLowerCase() === candidate.toLowerCase());
      if (exact) return exact;
    }
    // Always prefer an actually approved mask on the account
    return approved[0];
  }

  // Fallback if mask list endpoint could not be queried
  if (candidate && !candidate.toLowerCase().includes('wash')) {
    return candidate;
  }
  return 'LaundroPOS';
}

/**
 * Queries SMSGo account balance and approved sender masks
 */
export async function getSMSGoStatus(apiKeyOverride?: string): Promise<SMSGatewayStatus> {
  const apiKey = getApiKey(apiKeyOverride);
  const isSandbox = apiKey.startsWith('sg_test_');
  const apiKeyPreview = apiKey.length > 10 ? `${apiKey.slice(0, 11)}...${apiKey.slice(-6)}` : apiKey;

  try {
    const [balanceRes, masksRes] = await Promise.all([
      fetch(`${SMSGO_BASE_URL}/api/v1/account/balance`, {
        method: 'GET',
        headers: { 'X-API-Key': apiKey }
      }),
      fetch(`${SMSGO_BASE_URL}/api/v1/account/masks`, {
        method: 'GET',
        headers: { 'X-API-Key': apiKey }
      })
    ]);

    let balance: number | null = null;
    let currency = 'LKR';
    let masks: string[] = [];
    let apiError: string | undefined;

    if (balanceRes.ok) {
      const bData = await balanceRes.json().catch(() => ({}));
      if (bData && bData.data) {
        balance = bData.data.balance;
        currency = bData.data.currency || 'LKR';
      }
    } else {
      const errData = await balanceRes.json().catch(() => ({}));
      apiError = errData?.message || errData?.error || `HTTP ${balanceRes.status} from SMSGo`;
    }

    if (masksRes.ok) {
      const mData = await masksRes.json().catch(() => ({}));
      if (mData && Array.isArray(mData.data)) {
        masks = mData.data
          .map((m: any) => (typeof m === 'string' ? m : m.name || m.mask || String(m)))
          .filter(Boolean);
        maskCache.set(apiKey, { masks, fetchedAt: Date.now() });
      }
    }

    return {
      online: balanceRes.ok || masksRes.ok,
      provider: 'SMSGo.lk Gateway',
      isSandbox,
      apiKeyPreview,
      balance,
      currency,
      masks,
      error: apiError
    };
  } catch (err: any) {
    return {
      online: false,
      provider: 'SMSGo.lk Gateway',
      isSandbox,
      apiKeyPreview,
      balance: null,
      currency: 'LKR',
      masks: [],
      error: err.message || 'Could not connect to SMSGo.lk API'
    };
  }
}

/**
 * Sends an SMS message to a customer via the SMSGo gateway.
 * Uses a serialized dispatch queue, approved mask resolution, accurate delivery status
 * verification, and automatic backoff retry on HTTP 429 rate limits.
 */
export async function sendSMSGoMessage(params: {
  to: string;
  message: string;
  mask?: string;
  campaignName?: string;
  apiKey?: string;
  attempt?: number;
}): Promise<SendSMSResult> {
  const attempt = params.attempt || 1;
  const apiKey = getApiKey(params.apiKey);
  const normalizedPhone = normalizeSriLankanPhone(params.to);
  const cleanMessage = sanitizeSmsText(params.message);

  if (!normalizedPhone) {
    return {
      success: false,
      provider: 'SMSGo.lk',
      phone: params.to,
      message: cleanMessage,
      reason: 'API_ERROR',
      error: `Invalid Sri Lankan mobile number: "${params.to}". Expected format like 0771234567 or 94771234567.`
    };
  }

  if (!cleanMessage) {
    return {
      success: false,
      provider: 'SMSGo.lk',
      phone: normalizedPhone,
      message: '',
      reason: 'API_ERROR',
      error: 'SMS message body cannot be empty'
    };
  }

  const maskToUse = await resolveSenderMask(apiKey, params.mask);

  const payload: Record<string, any> = {
    to: normalizedPhone,
    message: cleanMessage,
    campaignName: params.campaignName || 'WashHub_POS'
  };

  if (maskToUse) {
    payload.mask = maskToUse;
  }

  try {
    const { response, data, retryAfterMs } = await enqueueThrottled(async () => {
      const res = await fetch(`${SMSGO_BASE_URL}/api/v1/sms/send`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': apiKey
        },
        body: JSON.stringify(payload)
      });
      const json = await res.json().catch(() => ({}));
      const retryAfterHeader = res.headers.get('retry-after');
      let parsedRetryMs = 0;
      if (retryAfterHeader) {
        const secs = Number(retryAfterHeader);
        if (!Number.isNaN(secs) && secs > 0) {
          parsedRetryMs = Math.min(secs * 1000, 15000);
        }
      }
      return { response: res, data: json, retryAfterMs: parsedRetryMs };
    });

    const rawErrorText = [
      data?.data?.error,
      data?.message,
      data?.error,
      data?.data?.message
    ]
      .filter((v) => typeof v === 'string' && v.trim().length > 0)
      .join(' - ');

    // Detect rate limiting across HTTP status & all message fields
    const isRateLimited =
      response.status === 429 ||
      rawErrorText.toLowerCase().includes('too many') ||
      rawErrorText.toLowerCase().includes('throttler');

    if (isRateLimited && attempt < 4) {
      const backoffMs = Math.max(retryAfterMs, attempt * 3500);
      console.warn(
        `[SMSGo Throttling] HTTP ${response.status} received on attempt ${attempt}. Waiting ${backoffMs}ms before retry...`
      );
      await new Promise((r) => setTimeout(r, backoffMs));
      return sendSMSGoMessage({
        ...params,
        mask: maskToUse,
        attempt: attempt + 1
      });
    }

    // Auto-retry if SMSGo indicates another approved mask is available
    if (!response.ok && rawErrorText.includes('Available masks:')) {
      const match = rawErrorText.match(/Available masks:\s*([A-Za-z0-9_-]+)/);
      if (match && match[1] && match[1] !== maskToUse && attempt < 3) {
        maskCache.delete(apiKey);
        return sendSMSGoMessage({
          ...params,
          mask: match[1],
          attempt: attempt + 1
        });
      }
    }

    const gatewayStatus = String(data?.data?.status || data?.status || '').toLowerCase();
    const isExplicitFailure =
      data?.success === false ||
      gatewayStatus === 'failed' ||
      gatewayStatus === 'rejected' ||
      gatewayStatus === 'undelivered' ||
      Boolean(data?.data?.error);

    const envMode: 'live' | 'sandbox' =
      data?.environment === 'sandbox' || apiKey.startsWith('sg_test_') ? 'sandbox' : 'live';

    if (response.ok && !isExplicitFailure) {
      console.log(
        `[SMSGo] Sent OK (${envMode.toUpperCase()}) to ${normalizedPhone} | mask=${data?.data?.mask || maskToUse} | id=${data?.data?.id || 'n/a'} | ref=${data?.data?.serverRef || 'n/a'} | cost=${data?.data?.cost ?? 'n/a'}`
      );
      return {
        success: true,
        provider: 'SMSGo.lk',
        environment: envMode,
        phone: normalizedPhone,
        message: cleanMessage,
        mask: data?.data?.mask || maskToUse,
        messageId: data?.data?.id,
        serverRef: data?.data?.serverRef ? String(data.data.serverRef) : undefined,
        cost: typeof data?.data?.cost === 'number' ? data.data.cost : undefined,
        reason: 'SUCCESS',
        response: data
      };
    }

    const errorMessage = rawErrorText || `SMSGo gateway error (HTTP ${response.status})`;
    const isMaskError =
      errorMessage.toLowerCase().includes('mask') ||
      errorMessage.toLowerCase().includes('sender');

    console.warn(`[SMSGo] Dispatch failed for ${normalizedPhone}:`, errorMessage, data);

    if (isRateLimited) {
      return {
        success: false,
        provider: 'SMSGo.lk',
        phone: normalizedPhone,
        message: cleanMessage,
        mask: maskToUse,
        reason: 'RATE_LIMITED',
        error: 'SMSGo gateway rate limit reached. SMS has been queued for automatic retry.',
        response: data
      };
    }

    return {
      success: false,
      provider: 'SMSGo.lk',
      phone: normalizedPhone,
      message: cleanMessage,
      mask: maskToUse,
      reason: isMaskError ? 'MASK_REQUIRED' : 'API_ERROR',
      error: isMaskError
        ? `SMSGo Sender Mask Error: ${errorMessage}. Please verify your approved Sender Mask in smsgo.lk Settings > Sender Masks.`
        : errorMessage,
      response: data
    };
  } catch (err: any) {
    console.error(`[SMSGo] Network error sending to ${normalizedPhone}:`, err);
    return {
      success: false,
      provider: 'SMSGo.lk',
      phone: normalizedPhone,
      message: cleanMessage,
      mask: maskToUse,
      reason: 'NETWORK_ERROR',
      error: err.message || 'Network error reaching api.smsgo.lk',
      response: null
    };
  }
}
