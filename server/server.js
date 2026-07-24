import express from "express";
import cors from "cors";
import multer from "multer";
import "dotenv/config";

import { BASE_SYSTEM_PROMPT } from "./modules/base.js";
import { TELEGARUDA_OVERLAY } from "./modules/telegaruda.js";
import { MINDBALANCE_OVERLAY } from "./modules/mindbalance.js";
import { ANTENATAL_OVERLAY } from "./modules/antenatal.js";
import { PETSYNC_OVERLAY } from "./modules/petsync.js";
import { RISK_DETECTION_PROMPT, RISK_HALT_PROMPT } from "./modules/risk.js";
import { EXTRACTION_PROMPT } from "./modules/extraction.js";
import { SUMMARY_PROMPT } from "./modules/summary.js";

const app = express();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });
const allowedOrigins =
  process.env.APP_ORIGIN === "*"
    ? true
    : process.env.APP_ORIGIN
      ? process.env.APP_ORIGIN.split(",")
      : true;

app.use(cors({
  origin: allowedOrigins,
  credentials: true,
}));
app.use(express.json({ limit: "10mb" }));

const SARVAM = "https://api.sarvam.ai";
const OPENAI = "https://api.openai.com/v1";
const TELE_MANAS = "14416";

/* Languages Sarvam handles natively. Everything else -> OpenAI. */
const SARVAM_LANGS = new Set([
  "hi-IN", "ta-IN", "te-IN", "kn-IN", "ml-IN",
  "bn-IN", "mr-IN", "gu-IN", "pa-IN", "od-IN", "en-IN",
]);

/* Sarvam bulbul speakers. Verify current IDs at docs.sarvam.ai. */
const SARVAM_SPEAKER = { female: "anushka", male: "abhilash" };

const sarvamHeaders = { "api-subscription-key": process.env.SARVAM_KEY };

const MODULE_OVERLAYS = {
  telegaruda: TELEGARUDA_OVERLAY,
  mindbalance: MINDBALANCE_OVERLAY,
  antenatal: ANTENATAL_OVERLAY,
  petsync: PETSYNC_OVERLAY,
};

function buildSystemPrompt(moduleName = "mindbalance") {
  const overlay = MODULE_OVERLAYS[moduleName] || MODULE_OVERLAYS.mindbalance || "";
  return `${BASE_SYSTEM_PROMPT}\n\n${overlay}`.trim();
}

async function postOpenAIChat(payload, label = "chat") {
  const r = await fetch(`${OPENAI}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.OPENAI_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  const text = await r.text();
  if (!r.ok) {
    throw new Error(`${label} ${r.status}: ${text.slice(0, 300)}`);
  }

  return { response: r, text };
}

/* ---------------------------- TTS ---------------------------- */
app.post("/api/tts", async (req, res) => {
  const { text, lang, voice, langEn, gender = "female" } = req.body || {};
  if (!text?.trim()) return res.status(400).json({ error: "text required" });

  try {
    if (SARVAM_LANGS.has(lang)) {
      if (!process.env.SARVAM_KEY) throw new Error("SARVAM_KEY not configured on server");
      const r = await fetch(`${SARVAM}/text-to-speech`, {
        method: "POST",
        headers: { ...sarvamHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          text: text.slice(0, 1500),
          target_language_code: lang,
          speaker: SARVAM_SPEAKER[gender] || SARVAM_SPEAKER.female,
          model: "bulbul:v2",
          pace: 0.9,
          loudness: 1.0,
          speech_sample_rate: 22050,
          enable_preprocessing: true,
        }),
      });
      if (!r.ok) throw new Error(`Sarvam TTS ${r.status}: ${(await r.text()).slice(0, 300)}`);
      const j = await r.json();
      const audios = j.audios || j.audio || [];
      if (!audios.length) throw new Error("Sarvam returned no audio");
      const buf = Buffer.concat(audios.map((a) => Buffer.from(a, "base64")));
      res.set("Content-Type", "audio/wav").set("X-TTS-Engine", "sarvam:bulbul:v2").send(buf);
      return;
    }

    const r = await fetch(`${OPENAI}/audio/speech`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.OPENAI_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "gpt-4o-mini-tts",
        voice: voice || "shimmer",
        input: text.slice(0, 4000),
        instructions: `Speak entirely in ${langEn || "English"} with a natural native accent. Warm, calm, unhurried clinician tone.`,
        speed: 0.95,
      }),
    });
    if (!r.ok) throw new Error(`OpenAI TTS ${r.status}: ${(await r.text()).slice(0, 300)}`);
    res.set("Content-Type", "audio/mpeg").set("X-TTS-Engine", "openai:gpt-4o-mini-tts")
      .send(Buffer.from(await r.arrayBuffer()));
  } catch (e) {
    console.error("[tts]", e.message);
    res.status(502).json({ error: e.message });
  }
});

/* ---------------------------- STT ---------------------------- */
app.post("/api/stt", upload.single("file"), async (req, res) => {
  const lang = req.body.lang || "en-IN";
  if (!req.file) return res.status(400).json({ error: "file required" });

  try {
    const blob = new Blob([req.file.buffer], { type: req.file.mimetype || "audio/webm" });

    if (SARVAM_LANGS.has(lang)) {
      if (!process.env.SARVAM_KEY) throw new Error("SARVAM_KEY not configured on server");
      const fd = new FormData();
      fd.append("file", blob, "audio.webm");
      fd.append("model", "saarika:v2.5");
      fd.append("language_code", lang);
      const r = await fetch(`${SARVAM}/speech-to-text`, { method: "POST", headers: sarvamHeaders, body: fd });
      if (!r.ok) throw new Error(`Saarika ${r.status}: ${(await r.text()).slice(0, 300)}`);
      const j = await r.json();
      return res.json({ text: j.transcript ?? "", engine: "sarvam:saarika:v2.5" });
    }

    const fd = new FormData();
    fd.append("file", blob, "audio.webm");
    fd.append("model", "whisper-1");
    fd.append("language", lang.split("-")[0]);
    const r = await fetch(`${OPENAI}/audio/transcriptions`, {
      method: "POST", headers: { Authorization: `Bearer ${process.env.OPENAI_KEY}` }, body: fd,
    });
    if (!r.ok) throw new Error(`Whisper ${r.status}: ${(await r.text()).slice(0, 300)}`);
    const j = await r.json();
    res.json({ text: j.text ?? "", engine: "openai:whisper-1" });
  } catch (e) {
    console.error("[stt]", e.message);
    res.status(502).json({ error: e.message });
  }
});

/* --------------------- RISK DETECTION ----------------------- */
app.post("/api/risk-detect", async (req, res) => {
  try {
    const messages = Array.isArray(req.body?.messages) ? req.body.messages : [];
    const recent = messages.slice(-2);
    if (!recent.length) return res.status(400).json({ error: "messages required" });

    const { response, text } = await postOpenAIChat({
      model: "gpt-4o",
      temperature: 0,
      messages: [
        { role: "system", content: RISK_DETECTION_PROMPT },
        { role: "user", content: JSON.stringify({ recent_messages: recent }) },
      ],
      response_format: { type: "json_object" },
    }, "risk-detect");

    const parsed = JSON.parse(text);
    const halt = parsed?.risk === "possible" || parsed?.risk === "explicit";
    const resources = halt ? { primary: `Tele-MANAS ${TELE_MANAS}`, note: "Displayed from application constants." } : null;

    res.status(response.status).set("Content-Type", "application/json").send(JSON.stringify({
      ...parsed,
      halt,
      resources,
      crisis_prompt: halt ? RISK_HALT_PROMPT : null,
    }));
  } catch (e) {
    console.error("[risk-detect]", e.message);
    res.status(502).json({ error: e.message });
  }
});

/* -------------------- EXTRACTION ENDPOINT ------------------- */
app.post("/api/extract", async (req, res) => {
  try {
    const payload = req.body || {};
    const transcript = payload.transcript || "";
    const language = payload.language || "en";
    if (!transcript.trim()) return res.status(400).json({ error: "transcript required" });

    const { response, text } = await postOpenAIChat({
      model: "gpt-4o",
      temperature: 0.1,
      messages: [
        { role: "system", content: EXTRACTION_PROMPT + `\nThe transcript language is ${language}.` },
        { role: "user", content: transcript },
      ],
      response_format: { type: "json_object" },
    }, "extract");

    res.status(response.status).set("Content-Type", "application/json").send(text);
  } catch (e) {
    console.error("[extract]", e.message);
    res.status(502).json({ error: e.message });
  }
});

/* --------------------- SUMMARY ENDPOINT --------------------- */
app.post("/api/summary", async (req, res) => {
  try {
    const payload = req.body || {};
    if (!payload.history && !payload.patient) return res.status(400).json({ error: "summary payload required" });

    const { response, text } = await postOpenAIChat({
      model: "gpt-4o",
      temperature: 0.1,
      messages: [
        { role: "system", content: SUMMARY_PROMPT },
        { role: "user", content: JSON.stringify(payload) },
      ],
      response_format: { type: "json_object" },
    }, "summary");

    res.status(response.status).set("Content-Type", "application/json").send(text);
  } catch (e) {
    console.error("[summary]", e.message);
    res.status(502).json({ error: e.message });
  }
});

/* ---------------------------- CHAT --------------------------- */
app.post("/api/chat", async (req, res) => {
  try {
    const body = req.body || {};
    const moduleName = body.module || "mindbalance";
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const { response, text } = await postOpenAIChat({
      model: "gpt-4o",
      temperature: body.temperature ?? 0.3,
      ...(body.response_format ? { response_format: body.response_format } : {}),
      messages: [
        { role: "system", content: buildSystemPrompt(moduleName) },
        ...messages,
      ],
    }, "chat");

    res.status(response.status).set("Content-Type", "application/json").send(text);
  } catch (e) {
    console.error("[chat]", e.message);
    res.status(502).json({ error: e.message });
  }
});

/* --------------------------- HEALTH -------------------------- */
app.get("/api/health", (_req, res) => res.json({
  ok: true,
  openai: !!process.env.OPENAI_KEY,
  sarvam: !!process.env.SARVAM_KEY,
  sarvamLangs: [...SARVAM_LANGS],
}));

const port = process.env.PORT || 8787;
app.listen(port, () => {
  console.log(`triage proxy on :${port}`);
  if (!process.env.OPENAI_KEY) console.warn("  ⚠ OPENAI_KEY missing");
  if (!process.env.SARVAM_KEY) console.warn("  ⚠ SARVAM_KEY missing — Indic languages will fail");
});