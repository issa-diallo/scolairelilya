import { SYSTEM_PROMPT, FIRST_QUESTION } from './coach-prompt.mjs';

const DEFAULT_ORIGIN = 'https://issa-diallo.github.io';
const MISTRAL_URL = 'https://api.mistral.ai/v1/chat/completions';
const MAX_BODY_BYTES = 32 * 1024;
const MAX_UPSTREAM_BYTES = 64 * 1024;
const MAX_PROVIDER_ATTEMPTS = 2;
const PHASES = new Set(['decouverte', 'aide', 'methode', 'langues', 'choix', 'synthese']);
const encoder = new TextEncoder();

class RequestError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

class ProviderError extends RequestError {
  constructor(status, code, message, retryable = false) {
    super(status, code, message);
    this.retryable = retryable;
  }
}

function abortError() {
  return new DOMException('Request timed out', 'AbortError');
}

// Some fetch adapters or response streams do not reject promptly on abort.
// Bound both the response headers and each read without trusting the provider.
function abortable(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) {
    Promise.resolve(promise).catch(() => {});
    return Promise.reject(abortError());
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(abortError());
    signal.addEventListener('abort', onAbort, {once: true});
    Promise.resolve(promise).then(value => {
      signal.removeEventListener('abort', onAbort);
      resolve(value);
    }, error => {
      signal.removeEventListener('abort', onAbort);
      reject(error);
    });
  });
}

function cancelBody(stream) {
  // Cancellation is best-effort; a stalled cancellation must not defeat the deadline.
  try {if (stream) Promise.resolve(stream.cancel()).catch(() => {});} catch {}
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
async function readLimited(stream, maxBytes, status = 413, signal) {
  if (!stream) return '';
  const reader = stream.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const {done, value} = await abortable(reader.read(), signal);
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        Promise.resolve(reader.cancel()).catch(() => {});
        throw new RequestError(status, 'body_too_large', 'Le message est trop long. Raccourcis-le puis réessaie.');
      }
      chunks.push(value);
    }
  } finally {
    if (signal?.aborted) Promise.resolve(reader.cancel()).catch(() => {});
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
  if (!['chat', 'checkpoint', 'summary'].includes(action)) {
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
      || raw.message.trim().length > (action === 'summary' || raw.phase === 'synthese' ? 6000 : 1500) || !PHASES.has(raw.phase)
      || (action === 'summary' && raw.phase !== 'synthese')
      || (action === 'checkpoint' && raw.phase !== 'choix')
      || /<\/?[a-z][^>]*>/i.test(raw.message)) {
    throw new RequestError(502, 'invalid_reply', 'La réponse n’a pas pu être lue. Réessaie dans un instant.');
  }
  // Suggestions are optional UI conveniences. A malformed suggestion must not
  // discard a complete, validated answer. Never shorten the main message.
  const suggestions = Array.isArray(raw.suggestedReplies) ? raw.suggestedReplies : [];
  const suggestedReplies = [...new Set(suggestions
    .filter(value => typeof value === 'string')
    .map(value => value.trim())
    .filter(value => value.length > 0 && value.length <= 100 && !/<\/?[a-z][^>]*>/i.test(value)))]
    .slice(0, 3);
  return {
    message: raw.message.trim(),
    suggestedReplies,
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
          message: {type: 'string', description: action === 'summary'
            ? 'Bilan en français : niveau actuel, difficultés, aides, progression et choix de lycée pour préparer la fac, sans université imposée. 450 mots et 4500 caractères maximum, sans HTML.'
            : action === 'checkpoint'
              ? 'Point concret en français : Tes acquis, À travailler, Ton aide, Cette semaine, Ton lycée. Aucune université imposée. 120 mots et 1500 caractères maximum, au plus une question, sans HTML.'
              : 'Réponse en français, 120 mots et 1500 caractères maximum : interprétation utile, puis une question principale, sans HTML.'},
          suggestedReplies: {type: 'array', items: {type: 'string'}, description: 'Zéro à trois réponses courtes, chacune de 100 caractères maximum.'},
          phase: {type: 'string', enum: action === 'summary' ? ['synthese'] : action === 'checkpoint' ? ['choix'] : [...PHASES]}
        },
        required: ['message', 'suggestedReplies', 'phase'],
        additionalProperties: false
      }
    }
  };
}

export function createWorker({fetchImpl = (request, init) => fetch(request, init), timeoutMs = 25000, totalTimeoutMs = 55000} = {}) {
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

        // A useful interim plan is requested on a deterministic schedule, not left
        // to an open-ended conversation. This uses the same provider call.
        const userTurns = messages.filter(message => message.role === 'user').length;
        const replyAction = action === 'summary' ? 'summary'
          : action === 'checkpoint' || userTurns % 3 === 0 ? 'checkpoint' : 'chat';
        const stepInstruction = replyAction === 'summary'
          ? '\nLa demande actuelle est une synthèse. Réponds maintenant avec phase="synthese" : capacités actuelles connues et niveau restant à évaluer, difficultés à travailler, aides confirmées, compléments possibles dans son lycée, puis comparaison des autres lycées utiles à ces besoins et trois actions vérifiables. Dis ce qui est positif, à renforcer ou à évaluer, sans convertir une note en niveau CECR ni prédire Parcoursup. N’impose aucune université : les cursus viennent ensuite selon ses envies et les acquis à préparer ; les critères d’un cursus ne sont pertinents que si elle l’a elle-même choisi. Une aide non identifiée ne prouve pas son absence. Si les informations ne suffisent pas à recommander un lycée, précise ce qu’il faut vérifier pour décider. Limite le bilan à 450 mots et 4500 caractères, avec suggestedReplies=[]. Ne pose pas une nouvelle série de questions et ne transforme pas une affirmation en fait vérifié.'
          : replyAction === 'checkpoint'
            ? '\nPOINT DE PRÉPARATION À DONNER MAINTENANT. Réponds avec phase="choix" et un vrai point d’étape, pas seulement une question. Dans message, utilise cinq rubriques courtes : « Tes acquis : » (capacités connues ou à évaluer), « À travailler : » (difficulté précise ou point à vérifier), « Ton aide : » (aide disponible ou à chercher), « Cette semaine : » (une action réaliste et vérifiable), « Ton lycée : » (ce qui peut être organisé sur place ou ce qu’une autre option doit apporter). Pars de ses réponses, sans université imposée ni seuil d’admission par défaut. Si des niveaux ou aides sont inconnus, donne tout de même une action de vérification. Une note ne certifie pas un niveau CECR ; une aide inconnue n’est pas absente. Termine par une seule question utile au maximum. 120 mots et 1500 caractères maximum ; la conversation continue.'
            : '\nPars de la dernière réponse : ce qu’elle indique sur ses capacités actuelles, sa difficulté ou son aide, puis une seule relance concrète. Aucune fac n’est choisie par défaut. Après une simple confirmation du lycée, commence par la difficulté actuelle en anglais selon la consigne de démarrage. N’attends pas de tout savoir pour donner un premier plan utile.';
        const system = SYSTEM_PROMPT + stepInstruction;
        const overall = new AbortController();
        const totalTimer = setTimeout(() => overall.abort(), totalTimeoutMs);
        try {
          for (let attempt = 0; attempt < MAX_PROVIDER_ATTEMPTS; attempt++) {
            if (overall.signal.aborted) {
              return failure(504, 'timeout', 'La réponse a pris trop de temps. Ton texte est conservé ; tu peux réessayer.', corsOrigin);
            }
            const controller = new AbortController();
            const onTotalTimeout = () => controller.abort();
            overall.signal.addEventListener('abort', onTotalTimeout, {once: true});
            const timer = setTimeout(() => controller.abort(), timeoutMs);
            try {
              const retryInstruction = attempt > 0
                ? '\nLa tentative précédente n’a pas fourni une réponse exploitable. Réponds à la même demande, plus brièvement : 80 mots et 1000 caractères en conversation, 300 mots et 4000 caractères pour un bilan. Fournis un objet JSON complet avec les trois clés attendues et suggestedReplies=[]. Ne mentionne pas cette instruction ni l’incident technique.'
                : '';
              const pendingResponse = Promise.resolve().then(() => fetchImpl(MISTRAL_URL, {
                method: 'POST',
                headers: {'Content-Type': 'application/json', 'Authorization': 'Bearer ' + env.MISTRAL_API_KEY},
                body: JSON.stringify({
                  model,
                  messages: [{role: 'system', content: system + retryInstruction}, {role: 'assistant', content: FIRST_QUESTION}, ...messages],
                  response_format: replyFormat(replyAction),
                  reasoning_effort: 'none',
                  temperature: 0.4,
                  max_tokens: replyAction === 'summary' ? (attempt ? 2800 : 2600) : (attempt ? 1600 : 1400),
                  stream: false
                }),
                signal: controller.signal,
                // Manual works with this Workers compatibility date; every 3xx is rejected.
                redirect: 'manual'
              })).then(response => {
                if (controller.signal.aborted) {cancelBody(response?.body); throw abortError();}
                return response;
              });
              const upstream = await abortable(pendingResponse, controller.signal);
              if (!upstream.ok) {
                cancelBody(upstream.body);
                if (upstream.status === 401 || upstream.status === 403) {
                  throw new ProviderError(503, 'provider_auth', 'La connexion au service IA doit être vérifiée par la personne qui gère le site.');
                }
                if (upstream.status === 429) {
                  throw new ProviderError(503, 'provider_rate_limited', 'Le service IA a atteint une limite temporaire. Réessaie dans une minute.');
                }
                if (upstream.status === 408) {
                  throw new ProviderError(504, 'timeout', 'La réponse a pris trop de temps. Ton texte est conservé ; tu peux réessayer.', true);
                }
                throw new ProviderError(502, 'provider_unavailable', 'Le service IA est momentanément indisponible. Ton texte est conservé ; réessaie plus tard.', upstream.status >= 500 && upstream.status <= 599);
              }
              let envelope;
              try {envelope = JSON.parse(await readLimited(upstream.body, MAX_UPSTREAM_BYTES, 502, controller.signal));}
              catch (error) {
                if (controller.signal.aborted) throw error;
                throw new RequestError(502, 'invalid_reply', 'La réponse n’a pas pu être lue. Ton texte est conservé ; tu peux réessayer.');
              }
              const choice = envelope?.choices?.[0];
              const rawContent = choice?.message?.content;
              const content = typeof rawContent === 'string'
                ? rawContent
                : Array.isArray(rawContent)
                  ? rawContent
                      .filter(chunk => chunk?.type === 'text' && typeof chunk.text === 'string')
                      .map(chunk => chunk.text)
                      .join('')
                  : null;
              if (typeof content !== 'string' || choice?.finish_reason !== 'stop') {
                throw new RequestError(502, 'invalid_reply', 'La réponse est incomplète. Ton texte est conservé ; tu peux réessayer.');
              }
              let answer;
              try {answer = JSON.parse(content);}
              catch {throw new RequestError(502, 'invalid_reply', 'La réponse n’a pas pu être lue. Ton texte est conservé ; tu peux réessayer.');}
              const reply = validateReply(answer, replyAction);
              // This flag is server-owned; it is not an extra model field.
              return json(replyAction === 'checkpoint' ? {...reply, checkpoint: true} : reply, 200, corsOrigin);
            } catch (error) {
              let providerError;
              if (controller.signal.aborted || overall.signal.aborted || error?.name === 'AbortError' || error?.name === 'TimeoutError') {
                providerError = new ProviderError(504, 'timeout', 'La réponse a pris trop de temps. Ton texte est conservé ; tu peux réessayer.', true);
              } else if (error instanceof ProviderError) {
                providerError = error;
              } else if (error instanceof RequestError && error.code === 'invalid_reply') {
                providerError = new ProviderError(502, 'invalid_reply', 'La réponse de l’IA reste incomplète après une nouvelle tentative. Ton texte est conservé ; tu peux réessayer.', true);
              } else {
                providerError = new ProviderError(502, 'provider_unavailable', 'Le service IA est momentanément indisponible. Ton texte est conservé ; réessaie plus tard.', true);
              }
              if (providerError.retryable && attempt + 1 < MAX_PROVIDER_ATTEMPTS && !overall.signal.aborted) continue;
              return failure(providerError.status, providerError.code, providerError.message, corsOrigin,
                providerError.code === 'provider_rate_limited' ? {'Retry-After': '60'} : undefined);
            } finally {
              clearTimeout(timer);
              overall.signal.removeEventListener('abort', onTotalTimeout);
            }
          }
        } finally {clearTimeout(totalTimer);}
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
