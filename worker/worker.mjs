import { SYSTEM_PROMPT, FIRST_QUESTION } from './coach-prompt.mjs';

const DEFAULT_ORIGIN = 'https://issa-diallo.github.io';
const MISTRAL_URL = 'https://api.mistral.ai/v1/chat/completions';
const MAX_BODY_BYTES = 32 * 1024;
const MAX_UPSTREAM_BYTES = 64 * 1024;
const PHASES = new Set(['decouverte', 'aide', 'methode', 'langues', 'choix', 'synthese']);
const encoder = new TextEncoder();

class RequestError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function originFor(env) {
  const value = env.ALLOWED_ORIGIN || DEFAULT_ORIGIN;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.origin === value ? value : null;
  } catch {
    return null;
  }
}

function isConfigured(env) {
  return typeof env.MISTRAL_API_KEY === 'string' && env.MISTRAL_API_KEY.length > 0
    && typeof env.FAMILY_ACCESS_CODE === 'string' && env.FAMILY_ACCESS_CODE.length >= 16
    && env.FAMILY_ACCESS_CODE.length <= 128
    && typeof env.RATE_LIMITER?.limit === 'function'
    && Boolean(originFor(env))
    && /^[a-z0-9][a-z0-9._-]{0,80}$/i.test(env.MISTRAL_MODEL || 'mistral-small-latest');
}

function headersFor(origin) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Vary': 'Origin',
    'Referrer-Policy': 'no-referrer'
  };
  if (origin) headers['Access-Control-Allow-Origin'] = origin;
  return headers;
}

function json(data, status, origin, extra = {}) {
  return new Response(JSON.stringify(data), {status, headers: {...headersFor(origin), ...extra}});
}

function failure(status, code, message, origin, extra) {
  return json({error: {code, message}}, status, origin, extra);
}

async function digest(value) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
}

async function codeMatches(received, expected) {
  const [a, b] = await Promise.all([digest(received), digest(expected)]);
  let different = 0;
  for (let i = 0; i < a.length; i++) different |= a[i] ^ b[i];
  return different === 0;
}

async function opaqueKey(value) {
  return Array.from(await digest(value), byte => byte.toString(16).padStart(2, '0')).join('');
}

// Read the stream ourselves: Content-Length is optional and cannot be trusted.
async function readLimited(stream, maxBytes, status = 413) {
  if (!stream) return '';
  const reader = stream.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new RequestError(status, 'body_too_large', 'Le message est trop long. Raccourcis-le puis réessaie.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const combined = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {combined.set(chunk, offset); offset += chunk.byteLength;}
  return new TextDecoder('utf-8', {fatal: true, ignoreBOM: false}).decode(combined);
}

function validatePayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)
      || Object.keys(payload).some(key => !['messages', 'action'].includes(key))) {
    throw new RequestError(400, 'invalid_request', 'Le format de la demande est incorrect.');
  }
  const action = payload.action ?? 'chat';
  if (!['chat', 'summary'].includes(action)) {
    throw new RequestError(400, 'invalid_action', 'Cette action n’est pas disponible.');
  }
  if (!Array.isArray(payload.messages) || payload.messages.length < 1 || payload.messages.length > 40) {
    throw new RequestError(400, 'invalid_history', 'Prépare une synthèse ou commence une nouvelle discussion.');
  }
  if (payload.messages[0]?.role !== 'user') {
    throw new RequestError(400, 'invalid_history', 'La discussion doit commencer par ta première réponse.');
  }
  let total = 0;
  let previousRole = '';
  const messages = payload.messages.map(message => {
    if (!message || typeof message !== 'object' || Array.isArray(message)
        || Object.keys(message).some(key => !['role', 'content'].includes(key))
        || !['user', 'assistant'].includes(message.role)
        || previousRole === message.role
        || typeof message.content !== 'string'
        || message.content.trim().length === 0 || message.content.length > 1500
        || /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(message.content)) {
      throw new RequestError(400, 'invalid_history', 'La discussion ne peut pas être envoyée sous cette forme.');
    }
    previousRole = message.role;
    total += message.content.length;
    return {role: message.role, content: message.content};
  });
  if (previousRole !== 'user' || total > 20000) {
    throw new RequestError(400, 'invalid_history', 'La discussion est trop longue ou ton dernier message manque.');
  }
  return {action, messages};
}

function validateReply(raw, action) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)
      || typeof raw.message !== 'string' || raw.message.trim().length === 0
      || raw.message.length > (action === 'summary' || raw.phase === 'synthese' ? 6000 : 1500) || !PHASES.has(raw.phase)
      || (action === 'summary' && raw.phase !== 'synthese')
      || !Array.isArray(raw.suggestedReplies) || raw.suggestedReplies.length > 3
      || raw.suggestedReplies.some(value => typeof value !== 'string' || value.length > 100 || !value.trim())
      || /<\/?[a-z][^>]*>/i.test(raw.message)
      || raw.suggestedReplies.some(value => /<\/?[a-z][^>]*>/i.test(value))) {
    throw new RequestError(502, 'invalid_reply', 'La réponse n’a pas pu être lue. Réessaie dans un instant.');
  }
  return {
    message: raw.message.trim(),
    suggestedReplies: raw.suggestedReplies.map(value => value.trim()),
    phase: raw.phase
  };
}

function replyFormat(action) {
  return {
    type: 'json_schema',
    json_schema: {
      name: 'orientation_reply',
      strict: true,
      schema: {
        type: 'object',
        properties: {
          message: {type: 'string'},
          suggestedReplies: {type: 'array', items: {type: 'string'}},
          phase: {type: 'string', enum: action === 'summary' ? ['synthese'] : [...PHASES]}
        },
        required: ['message', 'suggestedReplies', 'phase'],
        additionalProperties: false
      }
    }
  };
}

export function createWorker({fetchImpl = (request, init) => fetch(request, init), timeoutMs = 25000} = {}) {
  return {
    async fetch(request, env) {
      const allowedOrigin = originFor(env);
      const origin = request.headers.get('Origin');
      const corsOrigin = origin && origin === allowedOrigin ? origin : null;
      const path = new URL(request.url).pathname;

      if (origin && !corsOrigin) {
        return failure(403, 'origin_denied', 'Cette origine n’est pas autorisée.', null);
      }
      if (!['/chat', '/health'].includes(path)) {
        return failure(404, 'not_found', 'Cette page n’existe pas.', corsOrigin);
      }

      if (request.method === 'OPTIONS') {
        const method = request.headers.get('Access-Control-Request-Method');
        const requestedHeaders = (request.headers.get('Access-Control-Request-Headers') || '')
          .toLowerCase().split(',').map(value => value.trim()).filter(Boolean);
        if (!corsOrigin || !['POST', 'GET'].includes(method)
            || requestedHeaders.some(name => !['content-type', 'x-family-code'].includes(name))) {
          return failure(403, 'preflight_denied', 'Cette demande n’est pas autorisée.', corsOrigin);
        }
        return new Response(null, {status: 204, headers: {
          ...headersFor(corsOrigin),
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, X-Family-Code',
          'Access-Control-Max-Age': '600'
        }});
      }

      if (path === '/health' && request.method === 'GET') {
        return json({configured: isConfigured(env)}, 200, corsOrigin);
      }
      if (path !== '/chat' || request.method !== 'POST') {
        return failure(405, 'method_not_allowed', 'Cette méthode n’est pas disponible.', corsOrigin,
          {Allow: path === '/health' ? 'GET, OPTIONS' : 'POST, OPTIONS'});
      }
      // CORS is not authentication. Both the exact browser origin and the secret code are checked.
      if (!corsOrigin) return failure(403, 'origin_required', 'Ouvre la discussion depuis le site.', null);
      if (!isConfigured(env)) {
        return failure(503, 'not_configured', 'La conversation n’est pas encore activée.', corsOrigin);
      }

      try {
        const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
        const access = await env.RATE_LIMITER.limit({key: 'access:' + await opaqueKey(ip)});
        if (!access.success) return failure(429, 'rate_limited', 'Attends une minute avant de réessayer.', corsOrigin, {'Retry-After': '60'});

        const familyCode = request.headers.get('X-Family-Code') || '';
        if (familyCode.length > 128 || !await codeMatches(familyCode, env.FAMILY_ACCESS_CODE)) {
          return failure(401, 'access_denied', 'Le code familial n’est pas correct.', corsOrigin);
        }

        const family = await env.RATE_LIMITER.limit({key: 'family:chat'});
        if (!family.success) return failure(429, 'rate_limited', 'Attends une minute avant de continuer.', corsOrigin, {'Retry-After': '60'});

        if ((request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase() !== 'application/json') {
          return failure(415, 'content_type', 'La demande doit être envoyée au format JSON.', corsOrigin);
        }
        const contentLength = request.headers.get('Content-Length');
        if (contentLength && /^\d+$/.test(contentLength) && Number(contentLength) > MAX_BODY_BYTES) {
          return failure(413, 'body_too_large', 'Le message est trop long. Raccourcis-le puis réessaie.', corsOrigin);
        }

        let payload;
        try {payload = JSON.parse(await readLimited(request.body, MAX_BODY_BYTES));}
        catch (error) {
          if (error instanceof RequestError) throw error;
          throw new RequestError(400, 'invalid_json', 'Le message n’a pas pu être lu.');
        }
        const {messages, action} = validatePayload(payload);
        const model = env.MISTRAL_MODEL || 'mistral-small-latest';
        if (!/^[a-z0-9][a-z0-9._-]{0,80}$/i.test(model)) {
          return failure(503, 'not_configured', 'La conversation n’est pas encore activée.', corsOrigin);
        }

        const summaryInstruction = action === 'summary'
          ? '\nLa demande actuelle est une synthèse. Réponds maintenant avec phase="synthese" : besoins observés, preuves ou exemples, inconnues, options comparées sans préférence familiale prédéterminée, recommandation conditionnelle et trois démarches. Ne pose pas une nouvelle série de questions. Ne transforme pas une affirmation en fait vérifié.'
          : '';
        const system = SYSTEM_PROMPT + summaryInstruction;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
          const upstream = await fetchImpl(MISTRAL_URL, {
            method: 'POST',
            headers: {'Content-Type': 'application/json', 'Authorization': 'Bearer ' + env.MISTRAL_API_KEY},
            body: JSON.stringify({
              model,
              messages: [{role: 'system', content: system}, {role: 'assistant', content: FIRST_QUESTION}, ...messages],
              response_format: replyFormat(action),
              reasoning_effort: 'none',
              temperature: 0.4,
              max_tokens: action === 'summary' ? 1400 : 850,
              stream: false
            }),
            signal: controller.signal,
            // Manual works with this Workers compatibility date; !ok below rejects every 3xx.
            redirect: 'manual'
          });
          if (!upstream.ok) {
            await upstream.body?.cancel().catch(() => {});
            return failure(upstream.status === 429 || upstream.status === 401 || upstream.status === 403 ? 503 : 502,
              'provider_unavailable', 'L’assistant est momentanément indisponible. Réessaie plus tard.', corsOrigin);
          }
          let envelope;
          try {envelope = JSON.parse(await readLimited(upstream.body, MAX_UPSTREAM_BYTES, 502));}
          catch (error) {
            if (controller.signal.aborted) throw error;
            throw new RequestError(502, 'invalid_reply', 'La réponse n’a pas pu être lue. Réessaie dans un instant.');
          }
          const rawContent = envelope?.choices?.[0]?.message?.content;
          const content = typeof rawContent === 'string'
            ? rawContent
            : Array.isArray(rawContent)
              ? rawContent
                  .filter(chunk => chunk?.type === 'text' && typeof chunk.text === 'string')
                  .map(chunk => chunk.text)
                  .join('')
              : null;
          if (typeof content !== 'string' || envelope.choices[0].finish_reason === 'length') {
            throw new RequestError(502, 'invalid_reply', 'La réponse est incomplète. Réessaie dans un instant.');
          }
          let answer;
          try {answer = JSON.parse(content);}
          catch {throw new RequestError(502, 'invalid_reply', 'La réponse n’a pas pu être lue. Réessaie dans un instant.');}
          return json(validateReply(answer, action), 200, corsOrigin);
        } catch (error) {
          if (controller.signal.aborted || error?.name === 'AbortError' || error?.name === 'TimeoutError') {
            return failure(504, 'timeout', 'La réponse a pris trop de temps. Tu peux réessayer.', corsOrigin);
          }
          if (error instanceof RequestError) throw error;
          return failure(502, 'provider_unavailable', 'L’assistant ne répond pas pour le moment. Réessaie plus tard.', corsOrigin);
        } finally {clearTimeout(timer);}
      } catch (error) {
        if (error instanceof RequestError) return failure(error.status, error.code, error.message, corsOrigin);
        // A missing/unavailable limiter never silently turns into unrestricted paid requests.
        return failure(503, 'temporarily_unavailable', 'La conversation est momentanément indisponible.', corsOrigin);
      }
    }
  };
}

export {FIRST_QUESTION};
export default createWorker();
