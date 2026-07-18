import express from "express";
import cors from "cors";
import multer from "multer";
import "dotenv/config";

const app = express();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });

app.use(cors({ origin: process.env.APP_ORIGIN?.split(",") || true }));
app.use(express.json({ limit: "10mb" }));

const SARVAM = "https://api.sarvam.ai";
const OPENAI = "https://api.openai.com/v1";

/* Languages Sarvam handles natively. Everything else -> OpenAI. */
const SARVAM_LANGS = new Set([
  "hi-IN", "ta-IN", "te-IN", "kn-IN", "ml-IN",
  "bn-IN", "mr-IN", "gu-IN", "pa-IN", "od-IN", "en-IN",
]);

/* Sarvam bulbul speakers. Verify current IDs at docs.sarvam.ai. */
const SARVAM_SPEAKER = { female: "anushka", male: "abhilash" };

const sarvamHeaders = { "api-subscription-key": process.env.SARVAM_KEY };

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

/* ---------------------------- CHAT --------------------------- */
app.post("/api/chat", async (req, res) => {
  try {
    const r = await fetch(`${OPENAI}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.OPENAI_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: "gpt-4o", ...req.body }),
    });
    res.status(r.status).set("Content-Type", "application/json").send(await r.text());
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