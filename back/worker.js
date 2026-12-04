const DEFAULT_GEMINI_MODEL = "gemini-3.1-flash-lite";
const MAX_BODY_BYTES = 32 * 1024;

function formatKstTime(iso) {
  const d = iso ? new Date(iso) : new Date();
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
    .formatToParts(d)
    .reduce((acc, p) => {
      acc[p.type] = p.value;
      return acc;
    }, {});
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute} KST`;
}

function metNoWeatherText(symbol, precip) {
  const s = String(symbol || "").toLowerCase();
  if (s.includes("thunder")) return "천둥번개";
  if (s.includes("snow") || s.includes("sleet")) return "눈";
  if (s.includes("rain") || s.includes("drizzle") || precip > 0) return "비";
  if (s.includes("fog")) return "안개";
  return "";
}

function sanitizeAiReply(raw) {
  let reply = String(raw || "").trim();
  reply = reply.replace(/^\[나무가\]\s*/g, "").replace(/[*#]/g, "").trim();
  if (reply.length > 900) {
    reply = reply.slice(0, 900).trim();
  }
  return reply;
}

function resolveCorsOrigin(request, env) {
  const raw = String(env?.ALLOWED_ORIGINS || "").trim();
  if (!raw) return "*";
  const allowList = raw
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  const origin = request.headers.get("Origin") || "";
  if (origin && allowList.includes(origin)) return origin;
  return allowList[0] || "*";
}

function corsHeaders(request, env, extra = {}) {
  return {
    "Access-Control-Allow-Origin": resolveCorsOrigin(request, env),
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    "X-Content-Type-Options": "nosniff",
    ...extra,
  };
}

function jsonResponse(request, env, payload, status = 200, extraHeaders = {}) {
  return Response.json(payload, {
    status,
    headers: corsHeaders(request, env, {
      "Cache-Control": "no-store, max-age=0",
      Pragma: "no-cache",
      ...extraHeaders,
    }),
  });
}

async function handleWeather(request, env) {
  const upstream =
    "https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=33.249&lon=126.278";

  try {
    const response = await fetch(upstream, {
      headers: {
        "User-Agent": "litttl-farm/1.0 (https://litttl.com; unclelitttl@gmail.com)",
        Accept: "application/json",
      },
      cf: { cacheTtl: 0, cacheEverything: false },
    });
    if (!response.ok) throw new Error(`METNO ${response.status}`);
    const data = await response.json();
    const series = data?.properties?.timeseries;
    if (!Array.isArray(series) || !series.length) throw new Error("METNO empty");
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
    const symbol = next1.summary?.symbol_code || "";
    const precip = Number(next1.details?.precipitation_amount ?? 0);
    const rn = Number.isFinite(precip) ? precip : 0;
    const cloudPct = Number(instant.cloud_area_fraction);
    const caTot = Number.isFinite(cloudPct)
      ? Math.round((Math.max(0, Math.min(100, cloudPct)) / 100) * 10)
      : null;
    const ta = Number(instant.air_temperature);
    const ww = metNoWeatherText(symbol, rn);
    const sdTot = ww === "눈" ? Math.max(0.1, rn) : 0;

    return jsonResponse(request, env, {
      tm: formatKstTime(chosen.time),
      station: "벼락밭",
      ta: Number.isFinite(ta) ? ta : null,
      rn,
      sdTot,
      ww,
      caTot,
      source: "metno",
    });
  } catch {
    return jsonResponse(
      request,
      env,
      { error: "날씨 자료를 불러오지 못했습니다." },
      502
    );
  }
}

async function callGeminiOnce({ apiKey, model, systemInstruction, contents }) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent`;

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
      "User-Agent": "aistudio-build",
    },
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: systemInstruction }],
      },
      contents: [
        {
          role: "user",
          parts: [{ text: contents }],
        },
      ],
    }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new Error(data?.error?.message || `Gemini HTTP ${response.status}`);
    err.status = response.status;
    throw err;
  }

  const rawText = (data?.candidates?.[0]?.content?.parts || [])
    .map((part) => (typeof part?.text === "string" ? part.text : ""))
    .join("");
  return rawText;
}

function getCitrusSeasonInfo(rawDate) {
  const match = String(rawDate || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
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
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Seoul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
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

  let stage = "";
  if (month <= 2) {
    stage =
      "늦겨울 휴면 및 전정 준비기 (열매 수확이 끝나고 차가운 겨울 바람 속에서 다음 해를 위해 뿌리와 가지에 힘을 모으는 시기)";
  } else if (month <= 4) {
    stage =
      "봄 새순·꽃눈 발아기 (묵은 잎 사이로 연두빛 새순이 돋고 하얀 귤꽃을 피울 꽃망울이 부풀어 오르는 시기)";
  } else if (month === 5) {
    stage =
      "늦봄 귤꽃 만개기 (하얗고 작은 귤꽃이 온 가지에 피어나 서귀포 돌담 너머로 은은한 귤꽃 향기가 퍼지는 시기)";
  } else if (month <= 7) {
    stage =
      "초여름 어린 풋귤 자람기 (꽃이 진 자리에 작고 단단한 초록 열매가 맺혀 여름비와 햇살을 맞으며 자라는 시기)";
  } else if (month <= 9) {
    stage =
      "늦여름~초가을 청귤 성숙기 (진초록 청귤이 통통하게 자라며 뜨거운 햇살과 바닷바람 속에서 단맛과 과즙을 채워 가는 시기)";
  } else if (month === 10) {
    stage =
      "가을 착색 시작기 (선선한 가을바람과 맑은 햇살 아래 초록빛 열매 끝부터 서서히 연노랑과 주황빛이 물들기 시작하는 시기)";
  } else {
    stage =
      "늦가을~초겨울 감귤 완숙·수확기 (가지마다 탐스러운 주황빛 감귤이 묵직하게 익어 따뜻한 수확의 기쁨을 나누고 겨울을 맞이하는 시기)";
  }

  return `${year}년 ${month}월 ${day}일 · ${stage}`;
}

async function handleDiaryReply(request, env) {
  let rawTextBody = "";
  try {
    rawTextBody = await request.text();
  } catch {
    return jsonResponse(request, env, { error: "요청 본문을 읽지 못했어요." }, 400);
  }

  if (new TextEncoder().encode(rawTextBody).length > MAX_BODY_BYTES) {
    return jsonResponse(request, env, { error: "요청 크기가 너무 커요." }, 413);
  }

  let body = {};
  try {
    body = rawTextBody ? JSON.parse(rawTextBody) : {};
  } catch {
    return jsonResponse(request, env, { error: "잘못된 JSON 형식이에요." }, 400);
  }

  const text = typeof body?.diaryText === "string" ? body.diaryText.trim() : "";
  if (!text) {
    return jsonResponse(request, env, { error: "일기 내용이 비어 있어요." }, 400);
  }
  if (text.length > 2000) {
    return jsonResponse(
      request,
      env,
      { error: "일기는 2000자까지만 보낼 수 있어요." },
      400
    );
  }

  const apiKey = String(env?.GEMINI_API_KEY || "").trim();
  if (!apiKey) {
    return jsonResponse(
      request,
      env,
      { error: "AI 답장 API 키(GEMINI_API_KEY)가 설정되지 않았어요." },
      500
    );
  }

  const model = String(env?.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL;
  const treeLabel = String(body.treeName || "").trim().slice(0, 24) || "귤나무";
  const writerLabel = String(body.authorName || "").trim().slice(0, 20) || "가족";
  const moodLabel = String(body.iconLabel || "").trim().slice(0, 12);
  const seasonLabel = getCitrusSeasonInfo(body.diaryDate);

  const systemInstruction = [
    "당신은 제주 서귀포 벼락밭에서 자라는 따뜻한 감귤나무입니다.",
    "글쓴이가 오늘 남긴 일기를 읽고, 나무의 마음으로 다정한 답장을 써 주세요.",
    "말투는 가깝고 온기 있는 반말(~어, ~게, ~야)로 하며, 훈계나 가르침 대신 글쓴이의 감정과 하루에 진심으로 공감해 주세요.",
    "전달된 현재 시기(날짜와 감귤나무의 계절별 생육 단계)를 잘 고려해, 지금 계절에 맞는 나무의 모습(새순, 꽃망울, 귤꽃, 어린 풋귤, 청귤, 주황빛 익어가는 열매, 수확 후 겨울 쉼 등)과 제주의 바람·햇살·돌담·나뭇잎을 자연스럽게 녹여 주세요.",
    "현재 계절 시기와 맞지 않는 나무 모습(예: 겨울에 핀 귤꽃, 한여름에 다 익은 주황 감귤)은 쓰지 마세요.",
    "분량은 반드시 공백 포함 300자 내외(270자~330자)의 자연스럽게 끝맺는 글로 써 주세요.",
    '제목, "[나무가]" 같은 말머리, 마크다운 기호(*, #, -), 이모지, 해시태그는 넣지 마세요.',
  ].join("\n");

  const contents = [
    `나무 이름: ${treeLabel}`,
    `글쓴이: ${writerLabel}`,
    `현재 시기: ${seasonLabel}`,
    moodLabel ? `오늘의 기분: ${moodLabel}` : "",
    `일기 내용:\n${text}`,
  ]
    .filter(Boolean)
    .join("\n");

  try {
    let rawReply = "";
    try {
      rawReply = await callGeminiOnce({ apiKey, model, systemInstruction, contents });
    } catch (firstErr) {
      const firstStatus = Number(firstErr?.status) || 0;
      if (firstStatus === 400 || firstStatus === 402 || firstStatus === 403 || firstStatus === 404) {
        throw firstErr;
      }
      await new Promise((r) => setTimeout(r, 450));
      rawReply = await callGeminiOnce({ apiKey, model, systemInstruction, contents });
    }

    const reply = sanitizeAiReply(rawReply);
    if (!reply) {
      return jsonResponse(
        request,
        env,
        { error: "나무의 답장을 받아오지 못했어요. 잠시 뒤 다시 시도해 주세요." },
        502
      );
    }

    return jsonResponse(request, env, { reply }, 200);
  } catch (err) {
    const status = Number(err?.status) || 502;
    const rawMsg = String(err?.message || "");
    const keyIssue =
      status === 403 || rawMsg.includes("API_KEY_INVALID") || rawMsg.includes("API key");
    const message =
      status === 402
        ? "Gemini API 프로젝트의 무료 등급 또는 결제 상태를 확인해 주세요. (결제 연결이 없는 새 프로젝트 키로 발급하면 무료 등급을 쓸 수 있어요.)"
        : status === 429
          ? "잠시 요청이 몰려 답장을 쓰기 어려워요. 조금 뒤 다시 시도해 주세요."
          : keyIssue
            ? "Worker 설정에서 GEMINI_API_KEY 값을 다시 확인해 주세요."
            : "나무의 답장을 받아오지 못했어요. 잠시 뒤 다시 시도해 주세요.";

    return jsonResponse(
      request,
      env,
      { error: message },
      status >= 400 && status < 600 ? status : 502
    );
  }
}

export default {
  async fetch(request, env = {}) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: corsHeaders(request, env),
      });
    }

    if (request.method === "GET" && (url.pathname === "/" || url.pathname === "/health")) {
      return jsonResponse(request, env, {
        ok: true,
        service: "litttl-farm-api",
        endpoints: ["/api/weather", "/api/diary-reply"],
      });
    }

    if (request.method === "GET" && url.pathname === "/api/weather") {
      return handleWeather(request, env);
    }

    if (request.method === "POST" && url.pathname === "/api/diary-reply") {
      return handleDiaryReply(request, env);
    }

    return jsonResponse(request, env, { error: "Not found" }, 404);
  },
};
