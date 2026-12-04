import express from 'express';
import { GoogleGenAI } from '@google/genai';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontDir = path.join(__dirname, 'front');
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

export function createApp() {
const app = express();

app.disable('x-powered-by');
app.use(express.json({ limit: '32kb' }));

app.use((_req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
    'Content-Security-Policy': [
      "default-src 'self'",
      "script-src 'self' https://www.gstatic.com https://apis.google.com https://accounts.google.com https://www.googletagmanager.com",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: https:",
      "font-src 'self' data:",
      "connect-src 'self' https://*.workers.dev https://*.googleapis.com https://*.firebaseio.com https://*.firebaseapp.com wss://*.firebaseio.com https://www.gstatic.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com https://www.google-analytics.com https://*.google-analytics.com https://analytics.google.com https://*.analytics.google.com https://stats.g.doubleclick.net https://www.googletagmanager.com",
      "frame-src https://*.firebaseapp.com https://accounts.google.com",
      "object-src 'none'",
      "base-uri 'self'",
    ].join('; '),
  });
  next();
});

const rateBuckets = new Map();
function allowRate(bucketName, key, windowMs, maxHits) {
  const now = Date.now();
  const fullKey = `${bucketName}:${key}`;
  const prev = rateBuckets.get(fullKey) || [];
  const recent = prev.filter((ts) => now - ts < windowMs);
  if (recent.length >= maxHits) {
    rateBuckets.set(fullKey, recent);
    return false;
  }
  recent.push(now);
  rateBuckets.set(fullKey, recent);
  return true;
}

function getClientIp(req) {
  return req.headers['x-forwarded-for']?.toString().split(',')[0]?.trim() || req.ip || 'unknown';
}

function formatKstTime(iso) {
  const d = iso ? new Date(iso) : new Date();
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d).reduce((acc, p) => {
    acc[p.type] = p.value;
    return acc;
  }, {});
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute} KST`;
}

function metNoWeatherText(symbol, precip) {
  const s = String(symbol || '').toLowerCase();
  if (s.includes('thunder')) return '천둥번개';
  if (s.includes('snow') || s.includes('sleet')) return '눈';
  if (s.includes('rain') || s.includes('drizzle') || precip > 0) return '비';
  if (s.includes('fog')) return '안개';
  return '';
}

let weatherCache = { data: null, fetchedAt: 0 };
const WEATHER_CACHE_TTL_MS = 5 * 60 * 1000;

async function fetchMetNoWeatherOnce() {
  const url = 'https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=33.249&lon=126.278';
  const response = await fetch(url, {
    headers: {
      'User-Agent': 'litttl-farm/1.0 (https://litttl.com; unclelitttl@gmail.com)',
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) throw new Error(`METNO ${response.status}`);
  const data = await response.json();
  const series = data?.properties?.timeseries;
  if (!Array.isArray(series) || !series.length) throw new Error('METNO empty');
  const nowMs = Date.now();
  let chosen = series[0];
  let bestDiff = Math.abs(new Date(chosen.time).getTime() - nowMs);
  for (let i = 1; i < Math.min(series.length, 6); i++) {
    const diff = Math.abs(new Date(series[i].time).getTime() - nowMs);
    if (diff < bestDiff) {
      bestDiff = diff;
      chosen = series[i];
    }
  }
  const instant = chosen.data?.instant?.details || {};
  const next1 = chosen.data?.next_1_hours || chosen.data?.next_6_hours || {};
  const symbol = next1.summary?.symbol_code || '';
  const precip = Number(next1.details?.precipitation_amount ?? 0);
  const rn = Number.isFinite(precip) ? precip : 0;
  const cloudPct = Number(instant.cloud_area_fraction);
  const caTot = Number.isFinite(cloudPct) ? Math.round((Math.max(0, Math.min(100, cloudPct)) / 100) * 10) : null;
  const ta = Number(instant.air_temperature);
  const ww = metNoWeatherText(symbol, rn);
  const sdTot = ww === '눈' ? Math.max(0.1, rn) : 0;
  return {
    tm: formatKstTime(chosen.time),
    station: '벼락밭',
    ta: Number.isFinite(ta) ? ta : null,
    rn,
    sdTot,
    ww,
    caTot,
    source: 'metno',
  };
}

async function fetchMetNoWeather() {
  const now = Date.now();
  if (weatherCache.data && now - weatherCache.fetchedAt < WEATHER_CACHE_TTL_MS) {
    return weatherCache.data;
  }
  try {
    const fresh = await fetchMetNoWeatherOnce();
    weatherCache = { data: fresh, fetchedAt: Date.now() };
    return fresh;
  } catch (firstErr) {
    await new Promise((r) => setTimeout(r, 350));
    try {
      const retry = await fetchMetNoWeatherOnce();
      weatherCache = { data: retry, fetchedAt: Date.now() };
      return retry;
    } catch {
      if (weatherCache.data && now - weatherCache.fetchedAt < 60 * 60 * 1000) {
        return { ...weatherCache.data, stale: true };
      }
      throw firstErr;
    }
  }
}

app.get('/api/weather', async (req, res) => {
  if (!allowRate('weather', getClientIp(req), 15 * 60 * 1000, 60)) {
    return res.status(429).json({ error: '날씨 요청이 너무 많아요. 잠시 뒤 다시 시도해 주세요.' });
  }
  try {
    const weather = await fetchMetNoWeather();
    return res
      .set({
        'Cache-Control': 'no-store, max-age=0',
        Pragma: 'no-cache',
      })
      .json(weather);
  } catch {
    return res
      .status(502)
      .set('Cache-Control', 'no-store, max-age=0')
      .json({ error: '날씨 자료를 불러오지 못했습니다.' });
  }
});

function sanitizeAiReply(raw) {
  let reply = String(raw || '').trim();
  reply = reply.replace(/^\[나무가\]\s*/g, '').replace(/[*#]/g, '').trim();
  if (reply.length > 900) {
    reply = reply.slice(0, 900).trim();
  }
  return reply;
}

function getCitrusSeasonInfo(rawDate) {
  const match = String(rawDate || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  let year;
  let month;
  let day;
  if (match) {
    const m = Number(match[2]);
    const d = Number(match[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      year = Number(match[1]);
      month = m;
      day = d;
    }
  }
  if (!month) {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Seoul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .formatToParts(new Date())
      .reduce((acc, p) => {
        acc[p.type] = p.value;
        return acc;
      }, {});
    year = Number(parts.year);
    month = Number(parts.month);
    day = Number(parts.day);
  }

  let stage = '';
  if (month <= 2) {
    stage = '늦겨울 휴면 및 전정 준비기 (열매 수확이 끝나고 차가운 겨울 바람 속에서 다음 해를 위해 뿌리와 가지에 힘을 모으는 시기)';
  } else if (month <= 4) {
    stage = '봄 새순·꽃눈 발아기 (묵은 잎 사이로 연두빛 새순이 돋고 하얀 귤꽃을 피울 꽃망울이 부풀어 오르는 시기)';
  } else if (month === 5) {
    stage = '늦봄 귤꽃 만개기 (하얗고 작은 귤꽃이 온 가지에 피어나 서귀포 돌담 너머로 은은한 귤꽃 향기가 퍼지는 시기)';
  } else if (month <= 7) {
    stage = '초여름 어린 풋귤 자람기 (꽃이 진 자리에 작고 단단한 초록 열매가 맺혀 여름비와 햇살을 맞으며 자라는 시기)';
  } else if (month <= 9) {
    stage = '늦여름~초가을 청귤 성숙기 (진초록 청귤이 통통하게 자라며 뜨거운 햇살과 바닷바람 속에서 단맛과 과즙을 채워 가는 시기)';
  } else if (month === 10) {
    stage = '가을 착색 시작기 (선선한 가을바람과 맑은 햇살 아래 초록빛 열매 끝부터 서서히 연노랑과 주황빛이 물들기 시작하는 시기)';
  } else {
    stage = '늦가을~초겨울 감귤 완숙·수확기 (가지마다 탐스러운 주황빛 감귤이 묵직하게 익어 따뜻한 수확의 기쁨을 나누고 겨울을 맞이하는 시기)';
  }

  return `${year}년 ${month}월 ${day}일 · ${stage}`;
}

app.post('/api/diary-reply', async (req, res) => {
  if (!allowRate('diary-reply', getClientIp(req), 60 * 60 * 1000, 20)) {
    return res.status(429).json({ error: '요청이 너무 많아요. 잠시 뒤 다시 시도해 주세요.' });
  }

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const text = typeof body.diaryText === 'string' ? body.diaryText.trim() : '';
  if (!text) {
    return res.status(400).json({ error: '일기 내용이 비어 있어요.' });
  }
  if (text.length > 2000) {
    return res.status(400).json({ error: '일기는 2000자까지만 보낼 수 있어요.' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'AI 답장 API 키(GEMINI_API_KEY)가 설정되지 않았어요.' });
  }

  const treeLabel = String(body.treeName || '').trim().slice(0, 24) || '귤나무';
  const writerLabel = String(body.authorName || '').trim().slice(0, 20) || '가족';
  const moodLabel = String(body.iconLabel || '').trim().slice(0, 12);
  const seasonLabel = getCitrusSeasonInfo(body.diaryDate);

  const systemInstruction = [
    '당신은 제주 서귀포 벼락밭에서 자라는 따뜻한 감귤나무입니다.',
    '글쓴이가 오늘 남긴 일기를 읽고, 나무의 마음으로 다정한 답장을 써 주세요.',
    '말투는 가깝고 온기 있는 반말(~어, ~게, ~야)로 하며, 훈계나 가르침 대신 글쓴이의 감정과 하루에 진심으로 공감해 주세요.',
    '전달된 현재 시기(날짜와 감귤나무의 계절별 생육 단계)를 잘 고려해, 지금 계절에 맞는 나무의 모습(새순, 꽃망울, 귤꽃, 어린 풋귤, 청귤, 주황빛 익어가는 열매, 수확 후 겨울 쉼 등)과 제주의 바람·햇살·돌담·나뭇잎을 자연스럽게 녹여 주세요.',
    '현재 계절 시기와 맞지 않는 나무 모습(예: 겨울에 핀 귤꽃, 한여름에 다 익은 주황 감귤)은 쓰지 마세요.',
    '분량은 반드시 공백 포함 300자 내외(270자~330자)의 자연스럽게 끝맺는 글로 써 주세요.',
    '제목, "[나무가]" 같은 말머리, 마크다운 기호(*, #, -), 이모지, 해시태그는 넣지 마세요.',
  ].join('\n');

  const contents = [
    `나무 이름: ${treeLabel}`,
    `글쓴이: ${writerLabel}`,
    `현재 시기: ${seasonLabel}`,
    moodLabel ? `오늘의 기분: ${moodLabel}` : '',
    `일기 내용:\n${text}`,
  ].filter(Boolean).join('\n');

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const generateOnce = () => ai.models.generateContent({
    model: 'gemini-3.1-flash-lite',
    contents,
    config: {
      systemInstruction,
    },
  });

  try {
    let response;
    try {
      response = await generateOnce();
    } catch (firstErr) {
      const firstStatus = Number(firstErr?.status) || 0;
      if (firstStatus === 400 || firstStatus === 403 || firstStatus === 404) throw firstErr;
      await new Promise((r) => setTimeout(r, 450));
      response = await generateOnce();
    }

    const reply = sanitizeAiReply(response?.text);
    if (!reply) {
      return res.status(502).json({ error: '나무의 답장을 받아오지 못했어요. 잠시 뒤 다시 시도해 주세요.' });
    }
    return res
      .set({
        'Cache-Control': 'no-store, max-age=0',
      })
      .json({ reply });
  } catch (err) {
    const status = Number(err?.status) || 502;
    const rawMsg = String(err?.message || '');
    console.error('[diary-reply]', status, rawMsg);
    const keyIssue = status === 403 || rawMsg.includes('API_KEY_INVALID') || rawMsg.includes('API key');
    const message =
      status === 429
        ? '잠시 요청이 몰려 답장을 쓰기 어려워요. 조금 뒤 다시 시도해 주세요.'
        : keyIssue
          ? 'Settings > Secrets에서 GEMINI_API_KEY 설정을 확인해 주세요.'
          : '나무의 답장을 받아오지 못했어요. 잠시 뒤 다시 시도해 주세요.';
    return res.status(status >= 400 && status < 600 ? status : 502).json({ error: message });
  }
});

app.get('/js/config.js', (_req, res) => {
  const configPath = path.join(frontDir, 'js', 'config.js');
  let source = fs.readFileSync(configPath, 'utf8');

  const appletConfigPath = path.join(__dirname, 'firebase-applet-config.json');
  let firebaseConfig = {};

  if (fs.existsSync(appletConfigPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(appletConfigPath, 'utf8'));
      if (parsed && parsed.apiKey && parsed.projectId) {
        firebaseConfig = {
          apiKey: parsed.apiKey || '',
          authDomain: parsed.authDomain || '',
          projectId: parsed.projectId || '',
          appId: parsed.appId || '',
          firestoreDatabaseId: parsed.firestoreDatabaseId || '',
          storageBucket: parsed.storageBucket || '',
          messagingSenderId: parsed.messagingSenderId || '',
          measurementId: parsed.measurementId || process.env.FIREBASE_MEASUREMENT_ID || '',
        };
      }
    } catch {}
  } else if (
    process.env.FIREBASE_API_KEY ||
    process.env.FIREBASE_AUTH_DOMAIN ||
    process.env.FIREBASE_PROJECT_ID ||
    process.env.FIREBASE_APP_ID
  ) {
    firebaseConfig = {
      apiKey: process.env.FIREBASE_API_KEY || '',
      authDomain: process.env.FIREBASE_AUTH_DOMAIN || '',
      projectId: process.env.FIREBASE_PROJECT_ID || '',
      appId: process.env.FIREBASE_APP_ID || '',
      firestoreDatabaseId: process.env.FIREBASE_DATABASE_ID || '',
      measurementId: process.env.FIREBASE_MEASUREMENT_ID || '',
    };
  }

  if (firebaseConfig.apiKey && firebaseConfig.projectId) {
    source = source.replace(/firebase:\s*\{[^}]*\}/, `firebase: ${JSON.stringify(firebaseConfig)}`);
  }
  if (process.env.DIARY_REPLY_ENDPOINT) {
    source = source.replace(
      /diaryReplyEndpoint:\s*["'][^"']*["']/,
      `diaryReplyEndpoint: ${JSON.stringify(process.env.DIARY_REPLY_ENDPOINT)}`
    );
  }

  res.type('application/javascript; charset=utf-8').set('Cache-Control', 'no-store').send(source);
});

app.use(express.static(frontDir, {
  index: 'index.html',
  setHeaders(res, filePath) {
    if (/\.(png|svg|ico|woff2|ttf)$/i.test(filePath)) {
      res.set('Cache-Control', 'public, max-age=604800, immutable');
    } else if (/\.html$/i.test(filePath)) {
      res.set('Cache-Control', 'no-cache, no-store, must-revalidate');
    } else if (/\.(css|js)$/i.test(filePath)) {
      res.set('Cache-Control', 'no-cache, must-revalidate');
    }
  },
}));

app.use((req, res, next) => {
  if (req.method === 'GET' && !req.path.startsWith('/api/')) {
    return res.set('Cache-Control', 'no-cache, no-store, must-revalidate').sendFile(path.join(frontDir, 'index.html'));
  }
  next();
});

return app;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const app = createApp();
  app.listen(PORT, HOST, () => {
    console.log(`LITTTL. FARM server listening at http://${HOST}:${PORT}`);
  });
}
