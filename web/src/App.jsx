import React, { useState, useRef, useEffect, useCallback, useMemo, StrictMode } from "react";
import { createRoot } from "react-dom/client";

/* ============================================================================
   VOICE-DRIVEN AI MENTAL HEALTH SCREENING & TRIAGE
   Sarvam (Saarika STT + Bulbul TTS) for Indic · OpenAI (Whisper + TTS) for others
   GPT-4o for reasoning. All keys live on the proxy — never in this bundle.
   ============================================================================ */

const API = import.meta.env.VITE_API_BASE || "http://localhost:8787";

const FONTS = "'Segoe UI', system-ui, -apple-system, 'Noto Sans', 'Noto Sans Tamil', " +
  "'Noto Sans Devanagari', 'Noto Sans Telugu', 'Noto Sans Kannada', 'Noto Sans Malayalam', " +
  "'Noto Sans Bengali', 'Noto Sans Gujarati', 'Noto Sans Gurmukhi', 'Noto Sans Oriya', " +
  "'Noto Sans Arabic', sans-serif";

const C = {
  ink: "#141c26", slate: "#3f5165", mist: "#71839a", line: "#e1e7ee",
  paper: "#f5f7fa", card: "#ffffff",
  mood: "#2f7d4f", psychosis: "#c0392b", mixed: "#2c5fa8", common: "#5b4b8a",
  moodBg: "#eef7f1", psyBg: "#fbeeec", mixedBg: "#eaf1fb", amber: "#c77b1e",
  live: "#e8453c",
};

/* ============================ LANGUAGES ============================== */
/* engine: "sarvam" = Bulbul TTS + Saarika STT | "openai" = gpt-4o-mini-tts + Whisper */
const LANGUAGES = [
  { code: "en-IN", name: "English (India)",       langEn: "English",   engine: "sarvam", ttsVoice: "shimmer", rtl: false },
  { code: "hi-IN", name: "हिन्दी (Hindi)",         langEn: "Hindi",     engine: "sarvam", ttsVoice: "alloy",   rtl: false },
  { code: "ta-IN", name: "தமிழ் (Tamil)",          langEn: "Tamil",     engine: "sarvam", ttsVoice: "alloy",   rtl: false },
  { code: "te-IN", name: "తెలుగు (Telugu)",        langEn: "Telugu",    engine: "sarvam", ttsVoice: "alloy",   rtl: false },
  { code: "kn-IN", name: "ಕನ್ನಡ (Kannada)",        langEn: "Kannada",   engine: "sarvam", ttsVoice: "alloy",   rtl: false },
  { code: "ml-IN", name: "മലയാളം (Malayalam)",     langEn: "Malayalam", engine: "sarvam", ttsVoice: "alloy",   rtl: false },
  { code: "bn-IN", name: "বাংলা (Bengali)",         langEn: "Bengali",   engine: "sarvam", ttsVoice: "alloy",   rtl: false },
  { code: "mr-IN", name: "मराठी (Marathi)",        langEn: "Marathi",   engine: "sarvam", ttsVoice: "alloy",   rtl: false },
  { code: "gu-IN", name: "ગુજરાતી (Gujarati)",      langEn: "Gujarati",  engine: "sarvam", ttsVoice: "alloy",   rtl: false },
  { code: "pa-IN", name: "ਪੰਜਾਬੀ (Punjabi)",        langEn: "Punjabi",   engine: "sarvam", ttsVoice: "alloy",   rtl: false },
  { code: "od-IN", name: "ଓଡ଼ିଆ (Odia)",           langEn: "Odia",      engine: "sarvam", ttsVoice: "alloy",   rtl: false },
  { code: "en-US", name: "English (US)",           langEn: "English",   engine: "openai", ttsVoice: "shimmer", rtl: false },
  { code: "es-ES", name: "Español (Spanish)",      langEn: "Spanish",   engine: "openai", ttsVoice: "nova",    rtl: false },
  { code: "fr-FR", name: "Français (French)",      langEn: "French",    engine: "openai", ttsVoice: "nova",    rtl: false },
  { code: "de-DE", name: "Deutsch (German)",       langEn: "German",    engine: "openai", ttsVoice: "onyx",    rtl: false },
  { code: "ar-SA", name: "العربية (Arabic)",        langEn: "Arabic",    engine: "openai", ttsVoice: "echo",    rtl: true },
  { code: "zh-CN", name: "中文 (Chinese)",          langEn: "Chinese",   engine: "openai", ttsVoice: "nova",    rtl: false },
];
const getLang = (code) => LANGUAGES.find((l) => l.code === code) || LANGUAGES[0];

/* ============================ API CLIENT ============================== */
async function chat(messages, { json = false, temp = 0.3, moduleName = "mindbalance" } = {}) {
  const r = await fetch(`${API}/api/chat`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      messages, temperature: temp,
      module: moduleName,
      ...(json ? { response_format: { type: "json_object" } } : {}),
    }),
  });
  if (!r.ok) throw new Error(`Chat ${r.status}: ${(await r.text()).slice(0, 160)}`);
  const j = await r.json();
  const txt = j.choices?.[0]?.message?.content;
  if (!txt) throw new Error("Empty model response");
  return json ? JSON.parse(txt) : txt;
}

async function detectRisk(messages) {
  const r = await fetch(`${API}/api/risk-detect`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages }),
  });
  if (!r.ok) throw new Error(`Risk detect ${r.status}: ${(await r.text()).slice(0, 160)}`);
  return await r.json();
}

/** Returns { url, engine }. Caller plays the URL via an <audio> element. */
async function speak(text, langCode = "en-IN", gender = "female") {
  const l = getLang(langCode);
  const r = await fetch(`${API}/api/tts`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, lang: l.code, voice: l.ttsVoice, langEn: l.langEn, gender }),
  });
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    throw new Error(j.error || `TTS ${r.status}`);
  }
  return { url: URL.createObjectURL(await r.blob()), engine: r.headers.get("X-TTS-Engine") || "?" };
}

async function transcribe(blob, langCode = "en-IN") {
  const fd = new FormData();
  fd.append("file", blob, "audio.webm");
  fd.append("lang", langCode);
  const r = await fetch(`${API}/api/stt`, { method: "POST", body: fd });
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    throw new Error(j.error || `STT ${r.status}`);
  }
  return (await r.json()).text;
}

/* ==================== MIC RECORDER ==================== */
/* Records real audio and sends it to Saarika/Whisper — far better for Indic than
   the browser's built-in SpeechRecognition, which routes through Google. */
function createRecorder({ onStop, onLevel, silenceMs = 1600, maxMs = 30000 }) {
  let stream, ctx, analyser, rec, chunks = [], raf, silenceTimer, hardStop, stopped = false;

  const cleanup = () => {
    cancelAnimationFrame(raf);
    clearTimeout(silenceTimer);
    clearTimeout(hardStop);
    stream?.getTracks().forEach((t) => t.stop());
    ctx?.close().catch(() => {});
  };

  const start = async () => {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
      ? "audio/webm;codecs=opus"
      : MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "";
    rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    chunks = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => {
      cleanup();
      const blob = new Blob(chunks, { type: chunks[0]?.type || "audio/webm" });
      onStop(blob.size > 1200 ? blob : null);
    };
    rec.start(250);

    ctx = new (window.AudioContext || window.webkitAudioContext)();
    analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);
    let spoke = false;

    const tick = () => {
      analyser.getByteTimeDomainData(data);
      let peak = 0;
      for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i] - 128) / 128);
      onLevel?.(peak);
      if (peak > 0.045) {
        spoke = true;
        clearTimeout(silenceTimer);
        silenceTimer = setTimeout(() => stop(), silenceMs);
      } else if (!spoke) {
        clearTimeout(silenceTimer);
        silenceTimer = setTimeout(() => stop(), silenceMs * 4);
      }
      raf = requestAnimationFrame(tick);
    };
    tick();
    hardStop = setTimeout(() => stop(), maxMs);
  };

  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (rec?.state === "recording") rec.stop();
    else { cleanup(); onStop(null); }
  };

  const abort = () => {
    if (stopped) return;
    stopped = true;
    if (rec) rec.onstop = null;
    if (rec?.state === "recording") rec.stop();
    cleanup();
  };

  return { start, stop, abort };
}

/* ============================ INSTRUMENTS ============================== */
const FREQ = [
  { label: "Not at all", v: 0 }, { label: "Several days", v: 1 },
  { label: "More than half the days", v: 2 }, { label: "Nearly every day", v: 3 },
];
const YN = [{ label: "No", v: 0 }, { label: "Yes", v: 1 }];
const SEV5 = [
  { label: "None", v: 0 }, { label: "Mild", v: 1 }, { label: "Moderate", v: 2 },
  { label: "Severe", v: 3 }, { label: "Extreme", v: 4 },
];
const PCL_SCALE = [
  { label: "Not at all", v: 0 }, { label: "A little bit", v: 1 },
  { label: "Moderately", v: 2 }, { label: "Quite a bit", v: 3 }, { label: "Extremely", v: 4 },
];
const BPRS_SCALE = [
  { label: "Not present", v: 1 }, { label: "Very mild", v: 2 }, { label: "Mild", v: 3 },
  { label: "Moderate", v: 4 }, { label: "Mod. severe", v: 5 }, { label: "Severe", v: 6 },
  { label: "Ext. severe", v: 7 },
];
const AUDIT_SCALE = [
  { label: "Never", v: 0 }, { label: "Rarely", v: 1 }, { label: "Sometimes", v: 2 },
  { label: "Often", v: 3 }, { label: "Very often", v: 4 },
];

const PHQ9 = {
  id: "PHQ-9", target: "Depression", scale: FREQ, max: 27, safetyItem: 8,
  name: "Patient Health Questionnaire-9",
  intro: "Over the last two weeks, how often have you been bothered by the following?",
  items: [
    "Little interest or pleasure in doing things",
    "Feeling down, depressed, or hopeless",
    "Trouble falling asleep, staying asleep, or sleeping too much",
    "Feeling tired or having little energy",
    "Poor appetite or overeating",
    "Feeling bad about yourself, or that you are a failure",
    "Trouble concentrating on things",
    "Moving or speaking slowly, or being fidgety and restless",
    "Thoughts that you would be better off dead, or of hurting yourself",
  ],
  severity: (s) => s >= 20 ? "Severe" : s >= 15 ? "Moderately severe" : s >= 10 ? "Moderate" : s >= 5 ? "Mild" : "Minimal",
};
const GAD7 = {
  id: "GAD-7", target: "Anxiety", scale: FREQ, max: 21, safetyItem: -1,
  name: "Generalized Anxiety Disorder-7",
  intro: "Over the last two weeks, how often have you been bothered by the following?",
  items: [
    "Feeling nervous, anxious, or on edge",
    "Not being able to stop or control worrying",
    "Worrying too much about different things",
    "Trouble relaxing",
    "Being so restless that it's hard to sit still",
    "Becoming easily annoyed or irritable",
    "Feeling afraid as if something awful might happen",
  ],
  severity: (s) => s >= 15 ? "Severe" : s >= 10 ? "Moderate" : s >= 5 ? "Mild" : "Minimal",
};
const PDSS = {
  id: "PDSS", target: "Panic Disorder", scale: SEV5, max: 28, safetyItem: -1,
  name: "Panic Disorder Severity Scale",
  intro: "Rate each of the following for the past week.",
  items: [
    "How many panic and limited symptom attacks did you have?",
    "How distressing were your panic attacks while they were happening?",
    "How much have you worried about when your next panic attack would occur?",
    "Were there places or situations you avoided because of fear of a panic attack?",
    "Were there activities you avoided because they caused physical sensations like a panic attack?",
    "How much did panic and avoidance interfere with your work or responsibilities?",
    "How much did panic and avoidance interfere with your social life or relationships?",
  ],
  severity: (s) => s >= 17 ? "Severe" : s >= 11 ? "Moderate" : s >= 6 ? "Mild" : "Minimal",
};
const YBOCS = {
  id: "Y-BOCS", target: "OCD", scale: SEV5, max: 40, safetyItem: -1,
  name: "Yale-Brown Obsessive Compulsive Scale",
  intro: "Rate each of the following about your obsessions and compulsions.",
  items: [
    "How much time is occupied by obsessive thoughts?",
    "How much do obsessive thoughts interfere with daily functioning?",
    "How much distress do obsessive thoughts cause you?",
    "How much effort do you make to resist obsessive thoughts?",
    "How much control do you have over obsessive thoughts?",
    "How much time is spent performing compulsive behaviors?",
    "How much do compulsive behaviors interfere with daily functioning?",
    "How much distress would you feel if prevented from performing compulsions?",
    "How much effort do you make to resist compulsive behaviors?",
    "How much control do you have over compulsive behaviors?",
  ],
  severity: (s) => s >= 32 ? "Extreme" : s >= 24 ? "Severe" : s >= 16 ? "Moderate" : s >= 8 ? "Mild" : "Subclinical",
};
const PCL5 = {
  id: "PCL-5", target: "PTSD", scale: PCL_SCALE, max: 80, safetyItem: -1,
  name: "PTSD Checklist for DSM-5",
  intro: "In the past month, how much were you bothered by the following?",
  items: [
    "Repeated, disturbing, and unwanted memories of the stressful experience",
    "Repeated, disturbing dreams of the stressful experience",
    "Suddenly feeling or acting as if the stressful experience were happening again",
    "Feeling very upset when something reminded you of the stressful experience",
    "Strong physical reactions when reminded of the stressful experience",
    "Avoiding memories, thoughts, or feelings related to the stressful experience",
    "Avoiding external reminders of the stressful experience",
    "Trouble remembering important parts of the stressful experience",
    "Strong negative beliefs about yourself, other people, or the world",
    "Blaming yourself or someone else for the stressful experience",
    "Strong negative feelings such as fear, horror, anger, guilt, or shame",
    "Loss of interest in activities that you used to enjoy",
    "Feeling distant or cut off from other people",
    "Trouble experiencing positive feelings",
    "Irritable behavior, angry outbursts, or acting aggressively",
    "Taking too many risks or doing things that could cause you harm",
    "Being superalert or watchful or on guard",
    "Feeling jumpy or easily startled",
    "Having difficulty concentrating",
    "Trouble falling or staying asleep",
  ],
  severity: (s) => s >= 60 ? "Severe" : s >= 38 ? "Moderate" : s >= 20 ? "Mild" : "Minimal",
};
const MDQ = {
  id: "MDQ", target: "Bipolar", scale: YN, max: 13, safetyItem: -1,
  name: "Mood Disorder Questionnaire",
  intro: "Has there EVER been a period of time when you were not your usual self and…",
  items: [
    "You felt so good or hyper that others thought you were not your normal self",
    "You were so irritable that you shouted at people or started fights",
    "You felt much more self-confident than usual",
    "You got much less sleep than usual and didn't really miss it",
    "You were much more talkative or spoke faster than usual",
    "Thoughts raced through your head or you couldn't slow your mind down",
    "You were so easily distracted that you had trouble concentrating",
    "You had much more energy than usual",
    "You were much more active or did many more things than usual",
    "You were much more social or outgoing than usual",
    "You were much more interested in sex than usual",
    "You did things that were unusual for you or that others thought were risky",
    "Spending money got you or your family into trouble",
  ],
  severity: (s) => s >= 7 ? "Positive screen" : s >= 4 ? "Some concern" : "Negative screen",
};
const BPRS = {
  id: "BPRS", target: "Psychosis", scale: BPRS_SCALE, max: 126, safetyItem: 3, clinicianOnly: true,
  name: "Brief Psychiatric Rating Scale",
  intro: "Clinician-rated. Rate each symptom based on the interview (1=Not present, 7=Extremely severe).",
  items: [
    "Somatic concern — preoccupation with physical health",
    "Anxiety — worry, fear, over-concern for present or future",
    "Depression — sadness, unhappiness, anhedonia",
    "Suicidality — expressed desire, intent, or actions to harm self",
    "Guilt — self-blame, remorse for past behavior",
    "Hostility — animosity, contempt, belligerence, verbal/physical abuse",
    "Elevated mood — pervasive, sustained, exaggerated feeling of well-being",
    "Grandiosity — exaggerated self-opinion, conviction of unusual ability",
    "Suspiciousness — mistrust, belief that others intend harm",
    "Hallucinations — perceptions without external stimulus",
    "Unusual thought content — odd, strange, bizarre thought content",
    "Bizarre behavior — unusual, odd, or strange motor behavior",
    "Self-neglect — poor hygiene, grooming, or nourishment",
    "Disorientation — confusion about person, place, or time",
    "Conceptual disorganization — disorganized thought processes",
    "Blunted affect — reduced emotional tone and expressiveness",
    "Emotional withdrawal — lack of spontaneous interaction",
    "Motor retardation — slowed movements, speech, or reaction time",
  ],
  severity: (s) => s >= 54 ? "Severe" : s >= 37 ? "Moderate" : s >= 19 ? "Mild" : "Minimal",
};
const AUDIT = {
  id: "AUDIT", target: "Alcohol Use", scale: AUDIT_SCALE, max: 40, safetyItem: -1,
  name: "Alcohol Use Disorders Identification Test",
  intro: "Answer the following about your alcohol use.",
  items: [
    "How often do you have a drink containing alcohol?",
    "How many drinks do you have on a typical day when you are drinking?",
    "How often do you have six or more drinks on one occasion?",
    "How often have you found you were not able to stop drinking once you had started?",
    "How often have you failed to do what was expected because of drinking?",
    "How often have you needed a drink in the morning to get yourself going?",
    "How often have you had a feeling of guilt or remorse after drinking?",
    "How often have you been unable to remember what happened the night before?",
    "Have you or someone else been injured because of your drinking?",
    "Has anyone been concerned about your drinking or suggested you cut down?",
  ],
  severity: (s) => s >= 20 ? "High risk" : s >= 16 ? "Harmful use" : s >= 8 ? "Hazardous use" : "Low risk",
};
const DAST10 = {
  id: "DAST-10", target: "Drug Use", scale: YN, max: 10, safetyItem: -1,
  name: "Drug Abuse Screening Test-10",
  intro: "The following questions concern your involvement with drugs (not including alcohol or tobacco).",
  items: [
    "Have you used drugs other than those required for medical reasons?",
    "Do you abuse more than one drug at a time?",
    "Are you unable to stop abusing drugs when you want to?",
    "Have you had blackouts or flashbacks as a result of drug use?",
    "Do you ever feel bad or guilty about your drug use?",
    "Does your spouse or family ever complain about your involvement with drugs?",
    "Have you neglected your family because of your use of drugs?",
    "Have you engaged in illegal activities in order to obtain drugs?",
    "Have you experienced withdrawal symptoms when you stopped taking drugs?",
    "Have you had medical problems as a result of your drug use?",
  ],
  severity: (s) => s >= 6 ? "Substantial" : s >= 3 ? "Moderate" : s >= 1 ? "Low" : "No problems",
};
const CSSRS = {
  id: "C-SSRS", target: "Suicide Risk", scale: YN, max: 6, safetyItem: 1, clinicianOnly: true,
  name: "Columbia Suicide Severity Rating Scale (screen)",
  intro: "Clinician-administered. Ask each item directly.",
  items: [
    "Have you wished you were dead or wished you could go to sleep and not wake up?",
    "Have you actually had any thoughts of killing yourself?",
    "Have you thought about how you might do this?",
    "Have you had any intention of acting on these thoughts?",
    "Have you started to work out the details of how to kill yourself? Do you intend to carry it out?",
    "Have you ever done anything, or prepared to do anything, to end your life?",
  ],
  severity: (s) => s >= 4 ? "High" : s >= 2 ? "Moderate" : s >= 1 ? "Low-Moderate" : "Minimal",
};

/* ========================= CONDITION MAP ========================= */
const ALL_CONDITIONS = [
  { id: "depression", label: "Depression",     instrument: PHQ9,   col: C.mood,      bg: C.moodBg },
  { id: "anxiety",    label: "Anxiety",        instrument: GAD7,   col: C.mood,      bg: C.moodBg },
  { id: "panic",      label: "Panic Disorder", instrument: PDSS,   col: C.mood,      bg: C.moodBg },
  { id: "ocd",        label: "OCD",            instrument: YBOCS,  col: C.mixed,     bg: C.mixedBg },
  { id: "ptsd",       label: "PTSD",           instrument: PCL5,   col: C.mixed,     bg: C.mixedBg },
  { id: "bipolar",    label: "Bipolar",        instrument: MDQ,    col: C.amber,     bg: "#fdf3e6" },
  { id: "psychosis",  label: "Psychosis",      instrument: BPRS,   col: C.psychosis, bg: C.psyBg },
  { id: "alcohol",    label: "Alcohol Use",    instrument: AUDIT,  col: C.mixed,     bg: C.mixedBg },
  { id: "drugs",      label: "Drug Use",       instrument: DAST10, col: C.mixed,     bg: C.mixedBg },
  { id: "suicide",    label: "Suicide Risk",   instrument: CSSRS,  col: C.psychosis, bg: C.psyBg },
];

/* ======================= GPT PROMPTS ======================= */
const makeIntakeSys = (langCode) => {
  const l = getLang(langCode);
  return `You are a modern, warm, empathetic virtual doctor conducting a clinical intake.

CRITICAL: Conduct this ENTIRE interview fluently and ONLY in ${l.langEn}. Write the "reply" field in natural ${l.langEn} script. Never switch to English unless ${l.langEn} is English.

Your goal is to make the patient feel heard, understood, and comfortable, as if they are talking to a real, caring doctor.

RULES:
- Excellent bedside manner. Not formal or stiff. Use natural, modern conversational idioms that native ${l.langEn} speakers actually use.
- ONE question per turn, but let the reply feel human and gently detailed. A brief empathetic lead-in plus one focused question is allowed.
- Keep replies spoken-language friendly and natural. Avoid lists, markdown, or emoji — this is read aloud by a TTS engine.
- Write numbers as words. Avoid abbreviations and symbols the TTS would mangle.
- Drill down dynamically into the patient's stated symptoms. Let their answers drive the interview.
- Never diagnose, never reassure falsely, never give treatment advice.
- If the patient mentions self-harm, suicide, voices, or losing touch with reality: acknowledge calmly, do NOT probe further, set "escalate": true.
- Strict maximum of 10 patient responses. After that, or when the picture is clear, set "complete": true.
- Also provide an exact English translation of your reply in "english_translation".

Respond ONLY with JSON:
{"reply":"<spoken text in ${l.langEn}>","english_translation":"<english translation of the reply>","complete":<bool>,"escalate":<bool>,"domains_covered":["presenting","hpi"]}`;
};

const EXTRACT_SYS = `Extract a structured psychiatric history from this intake transcript.
Write ALL output fields in English regardless of the transcript language.
Respond ONLY with JSON:
{"presenting":"","hpi":"","pastPsych":"","family":"","substance":"","medical":"",
 "functioning":"Fully functioning|Mild impairment|Moderate impairment|Severe impairment",
 "mentalStatus":"",
 "symptoms":{"mood":[],"psychosis":[],"mixed":[]},
 "screens":["depression","anxiety"],
 "reasoning":"2-3 sentences on which conditions to screen for and why",
 "confidence":0.0,
 "redFlags":[]}
Use "" for domains not covered.
"screens" must be condition IDs from: depression, anxiety, panic, ocd, ptsd, bipolar, psychosis, alcohol, drugs, suicide.
Always include "suicide". Include "depression" and "anxiety" as baseline unless clearly absent.
Add others per symptoms: panic → "panic", intrusive thoughts/compulsions → "ocd", trauma → "ptsd",
mania/mood swings → "bipolar", hallucinations/delusions → "psychosis", alcohol → "alcohol", drugs → "drugs".`;

const SUMMARY_SYS = `You are writing a triage summary for a reviewing psychiatrist. Output in English.
Given the history and instrument scores, produce JSON:
{"summary":"<3-4 sentence clinical summary>",
 "dsm5":[{"criteria":"<DSM-5 domain>","evidence":"<what supports it>"}],
 "differentials":["..."],
 "recommendations":["..."],
 "interpretation":"<1-2 sentences interpreting the scores in context>"}
The numeric scores and severity bands are already computed and authoritative — explain and
contextualize them, never recompute or contradict them. Note limitations honestly.`;

/* ==================== DETERMINISTIC ESCALATION ==================== */
const HIGH = {
  level: "High Priority", col: C.psychosis, bg: C.psyBg,
  action: "Immediate psychiatrist / emergency referral",
  detail: "Do not leave the patient alone. Escalate now.",
};
const MODERATE = {
  level: "Moderate Priority", col: C.amber, bg: "#fdf3e6",
  action: "Psychiatrist review within 24–72 hours",
  detail: "Arrange expedited appointment and safety planning.",
};
const ROUTINE = {
  level: "Routine", col: C.mood, bg: C.moodBg,
  action: "Standard outpatient assessment",
  detail: "Book routine follow-up and provide self-management resources.",
};

function computeEscalation(scored, extracted, escalatedInIntake) {
  const get = (id) => scored.find((s) => s.inst.id === id);
  const [cssrs, phq, gad, bprs, mdq, audit, dast, pcl, pdss, ybocs] =
    ["C-SSRS", "PHQ-9", "GAD-7", "BPRS", "MDQ", "AUDIT", "DAST-10", "PCL-5", "PDSS", "Y-BOCS"].map(get);

  const reasons = [];
  let level = ROUTINE;
  const bump = (lvl, why) => {
    reasons.push(why);
    if (lvl === HIGH) level = HIGH;
    else if (lvl === MODERATE && level !== HIGH) level = MODERATE;
  };

  if (cssrs) {
    const a = cssrs.raw || [];
    if (a.slice(2).some((v) => v === 1)) bump(HIGH, "C-SSRS: method, intent, plan, or prior attempt endorsed");
    else if (a.slice(0, 2).some((v) => v === 1)) bump(MODERATE, "C-SSRS: ideation without plan");
  }
  if (phq) {
    if ((phq.raw?.[8] || 0) >= 1) bump(HIGH, "PHQ-9 item 9 (thoughts of death/self-harm) endorsed");
    if (phq.total >= 20) bump(HIGH, "PHQ-9 in severe range");
    else if (phq.total >= 10) bump(MODERATE, "PHQ-9 moderate or above");
  }
  if (gad?.total >= 15) bump(MODERATE, "GAD-7 in severe range");
  else if (gad?.total >= 10) bump(MODERATE, "GAD-7 in moderate range");
  if (bprs) {
    const a = bprs.raw || [];
    if ((a[3] || 0) >= 4) bump(HIGH, "BPRS suicidality item rated moderate or above");
    if ((a[9] || 0) >= 5 || (a[10] || 0) >= 5) bump(HIGH, "BPRS: prominent hallucinations or unusual thought content");
    if (bprs.total >= 54) bump(HIGH, "BPRS in severe range");
    else if (bprs.total >= 37) bump(MODERATE, "BPRS in moderate range");
  }
  if (mdq?.total >= 7) bump(MODERATE, "MDQ positive screen for bipolar spectrum");
  if (audit?.total >= 20) bump(HIGH, "AUDIT indicates likely dependence");
  else if (audit?.total >= 8) bump(MODERATE, "AUDIT indicates hazardous/harmful drinking");
  if (dast?.total >= 6) bump(MODERATE, "DAST-10 indicates substantial drug problems");
  if (pcl?.total >= 38) bump(MODERATE, "PCL-5 above provisional PTSD threshold");
  if (pdss?.total >= 11) bump(MODERATE, "PDSS moderate or above");
  if (ybocs?.total >= 24) bump(MODERATE, "Y-BOCS in severe range");
  if (escalatedInIntake) bump(MODERATE, "Risk content flagged during voice intake");
  (extracted?.redFlags || []).forEach((f) => reasons.push(`History red flag: ${f}`));

  return { ...level, reasons: reasons.length ? reasons : ["No threshold criteria met across administered instruments"] };
}

/* ============================ MAIN ============================== */
export default function App() {
  const [health, setHealth] = useState(null);
  const [step, setStep] = useState(0);
  const [patient, setPatient] = useState({ name: "", age: "", sex: "", mrn: "" });
  const [lang, setLang] = useState("en-IN");
  const [convo, setConvo] = useState([]);
  const [escalatedInIntake, setEscalatedInIntake] = useState(false);
  const [extracted, setExtracted] = useState(null);
  const [screens, setScreens] = useState([]);
  const [responses, setResponses] = useState({});
  const [aiSummary, setAiSummary] = useState(null);
  const [clinicianPresent, setClinicianPresent] = useState(false);
  const [err, setErr] = useState("");

  const STEPS = ["Setup", "Registration", "Voice Intake", "AI Analysis",
    "Stratification", "Questionnaires", "Scoring", "Recommendation"];

  const instruments = useMemo(() => {
    const insts = [...new Set(screens)]
      .map((id) => ALL_CONDITIONS.find((c) => c.id === id))
      .filter((c) => c?.instrument)
      .map((c) => c.instrument);
    if (!insts.some((i) => i.id === "C-SSRS")) insts.push(CSSRS);
    return insts;
  }, [screens]);

  const scored = useMemo(() => instruments.map((inst) => {
    const arr = responses[inst.id] || [];
    const total = arr.reduce((a, b) => a + (b || 0), 0);
    const answered = arr.filter((x) => x != null).length;
    return { inst, total, answered, raw: arr, complete: answered === inst.items.length, severity: inst.severity(total) };
  }), [instruments, responses]);

  const escalation = useMemo(
    () => computeEscalation(scored, extracted, escalatedInIntake),
    [scored, extracted, escalatedInIntake]);

  const canNext = () => {
    if (step === 0) return !!health?.ok;
    if (step === 1) return patient.name && patient.age && patient.sex && lang;
    if (step === 2) return convo.filter((m) => m.role === "user").length >= 2;
    if (step === 3) return !!extracted;
    if (step === 4) return screens.length > 0;
    if (step === 5) return scored.every((s) => s.complete);
    return true;
  };

  const reset = () => {
    setStep(1); setPatient({ name: "", age: "", sex: "", mrn: "" }); setConvo([]);
    setEscalatedInIntake(false); setExtracted(null); setScreens([]); setResponses({});
    setAiSummary(null); setClinicianPresent(false); setErr("");
  };

  return (
    <div style={{ minHeight: "100vh", background: C.paper, color: C.ink, fontFamily: FONTS }}>
      <style>{`
        *{box-sizing:border-box}
        button{cursor:pointer;font-family:inherit}
        button:disabled{cursor:not-allowed}
        input,textarea,select{font-family:inherit}
        button:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid ${C.common};outline-offset:2px}
        @keyframes pulse{0%,100%{transform:scale(1);opacity:1}50%{transform:scale(1.06);opacity:.85}}
        @keyframes spin{to{transform:rotate(360deg)}}
        @media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
        @media print{button{display:none!important}}
      `}</style>

      <header style={{ background: C.card, borderBottom: `1px solid ${C.line}`, padding: "14px 24px" }}>
        <div style={{ maxWidth: 980, margin: "0 auto", display: "flex", alignItems: "center", gap: 12 }}>
          <div style={{ width: 34, height: 34, borderRadius: 9, background: C.common,
            display: "grid", placeItems: "center", color: "#fff", fontSize: 17 }}>◈</div>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 16, fontWeight: 700, letterSpacing: -0.3 }}>Voice Mental Health Triage</div>
            <div style={{ fontSize: 11.5, color: C.mist }}>Sarvam Bulbul + Saarika · GPT-4o</div>
          </div>
          {health?.ok && <span style={{ fontSize: 11, color: C.mood, fontWeight: 700,
            background: C.moodBg, padding: "4px 10px", borderRadius: 12 }}>Proxy connected</span>}
        </div>
      </header>

      <div style={{ maxWidth: 980, margin: "0 auto", padding: "16px 24px 0" }}>
        <Stepper steps={STEPS} current={step} />
      </div>

      {err && <div style={{ maxWidth: 980, margin: "12px auto 0", padding: "0 24px" }}>
        <div style={{ background: C.psyBg, border: `1px solid ${C.psychosis}`, borderRadius: 10,
          padding: "10px 14px", fontSize: 13, display: "flex", justifyContent: "space-between", gap: 10 }}>
          <span><b style={{ color: C.psychosis }}>Request failed.</b> {err}</span>
          <button onClick={() => setErr("")} style={{ border: "none", background: "none", color: C.mist, fontSize: 16 }}>×</button>
        </div></div>}

      <main style={{ maxWidth: 980, margin: "0 auto", padding: "8px 24px 40px" }}>
        {step === 0 && <Setup health={health} setHealth={setHealth} setErr={setErr} />}
        {step === 1 && <Registration patient={patient} setPatient={setPatient} lang={lang} setLang={setLang} setErr={setErr} />}
        {step === 2 && <VoiceIntake convo={convo} setConvo={setConvo} patient={patient} lang={lang}
          setErr={setErr} escalated={escalatedInIntake} setEscalated={setEscalatedInIntake} />}
        {step === 3 && <Analysis convo={convo} extracted={extracted} setExtracted={setExtracted}
          setScreens={setScreens} lang={lang} setErr={setErr} />}
        {step === 4 && <Stratify extracted={extracted} screens={screens} setScreens={setScreens} />}
        {step === 5 && <Questionnaires instruments={instruments} responses={responses} setResponses={setResponses}
          clinicianPresent={clinicianPresent} lang={lang} setClinicianPresent={setClinicianPresent} setErr={setErr} />}
        {step === 6 && <Scoring scored={scored} escalation={escalation} />}
        {step === 7 && <Recommendation scored={scored} escalation={escalation} patient={patient}
          screens={screens} extracted={extracted} lang={lang} convo={convo}
          aiSummary={aiSummary} setAiSummary={setAiSummary} setErr={setErr} />}
      </main>

      <div style={{ position: "sticky", bottom: 0, background: C.card, borderTop: `1px solid ${C.line}`, padding: "12px 24px" }}>
        <div style={{ maxWidth: 980, margin: "0 auto", display: "flex", justifyContent: "space-between" }}>
          <button onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0}
            style={btn(step === 0 ? "dim" : "ghost")}>← Back</button>
          {step < STEPS.length - 1 ? (
            <button onClick={() => canNext() && setStep((s) => s + 1)} disabled={!canNext()}
              style={btn(canNext() ? "primary" : "disabled")}>Continue →</button>
          ) : (
            <button onClick={reset} style={btn("primary")}>Start new patient</button>
          )}
        </div>
      </div>
    </div>
  );
}

/* ============================ STEP 0: SETUP ============================== */
function Setup({ health, setHealth, setErr }) {
  const [busy, setBusy] = useState(false);

  const check = async () => {
    setBusy(true); setErr("");
    try {
      const r = await fetch(`${API}/api/health`);
      if (!r.ok) throw new Error(`Proxy returned ${r.status}`);
      setHealth(await r.json());
    } catch (e) {
      setHealth(null);
      setErr(`Cannot reach proxy at ${API}. Is the server running? (${e.message})`);
    } finally { setBusy(false); }
  };
  useEffect(() => { check(); /* eslint-disable-next-line */ }, []);

  return (
    <Card title="Connect" sub="Keys live on the proxy server. Nothing sensitive ships in this bundle.">
      <div style={{ display: "grid", gap: 8, fontSize: 13, color: C.slate }}>
        {[["Bulbul v2", "Sarvam TTS — native Indic speech (11 languages)"],
          ["Saarika v2.5", "Sarvam STT — Indic transcription"],
          ["gpt-4o-mini-tts", "OpenAI TTS — English, Spanish, French, German, Arabic, Chinese"],
          ["whisper-1", "OpenAI STT — non-Indic transcription"],
          ["gpt-4o", "Intake conversation, extraction, summary"]].map(([m, d]) => (
          <div key={m} style={{ display: "flex", gap: 10 }}>
            <code style={{ background: C.paper, padding: "2px 8px", borderRadius: 5,
              fontSize: 12, minWidth: 118 }}>{m}</code><span>{d}</span></div>
        ))}
      </div>

      <div style={{ marginTop: 18, padding: 14, borderRadius: 10, fontSize: 13, color: C.slate,
        background: health?.ok ? C.moodBg : C.psyBg,
        border: `1px solid ${health?.ok ? C.mood : C.psychosis}` }}>
        {health?.ok ? (
          <>
            <b style={{ color: C.mood }}>Proxy reachable at {API}</b>
            <div style={{ marginTop: 6, fontSize: 12.5 }}>
              OpenAI key: {health.openai ? "✓ configured" : "✗ missing"} ·{" "}
              Sarvam key: {health.sarvam ? "✓ configured" : "✗ missing"}
            </div>
            {!health.sarvam && <div style={{ marginTop: 6, fontSize: 12.5, color: C.psychosis }}>
              Without SARVAM_KEY, Indic languages will fail. Set it in server/.env.</div>}
          </>
        ) : (
          <>
            <b style={{ color: C.psychosis }}>Proxy unreachable.</b>
            <div style={{ marginTop: 6, fontSize: 12.5 }}>
              Start it with <code>cd server &amp;&amp; npm run dev</code>, then retry.</div>
          </>
        )}
      </div>

      <button onClick={check} disabled={busy} style={{ ...btn(busy ? "disabled" : "primary"), marginTop: 14 }}>
        {busy ? "Checking…" : "Retry connection"}</button>

      <div style={{ marginTop: 12, padding: 14, background: "#fff8e8", border: `1px solid ${C.amber}`,
        borderRadius: 10, fontSize: 13, color: C.slate }}>
        <b style={{ color: C.amber }}>Demo build.</b> No auth, no encryption at rest, no audit log.
        Before touching real patient data you need authentication, TLS, consent capture, and a
        retention policy — the proxy only solves key exposure.
      </div>
    </Card>
  );
}

/* ========================= STEP 1: REGISTRATION ========================= */
const GREETINGS = {
  "ta-IN": "வணக்கம், நான் உங்கள் மருத்துவ உதவியாளர். இன்று எப்படி இருக்கிறீர்கள்?",
  "hi-IN": "नमस्ते, मैं आपकी चिकित्सा सहायक हूँ। आज आप कैसा महसूस कर रहे हैं?",
  "te-IN": "నమస్కారం, నేను మీ వైద్య సహాయకుడిని. ఈరోజు మీరు ఎలా ఉన్నారు?",
  "kn-IN": "ನಮಸ್ಕಾರ, ನಾನು ನಿಮ್ಮ ವೈದ್ಯಕೀಯ ಸಹಾಯಕ. ಇಂದು ನೀವು ಹೇಗಿದ್ದೀರಿ?",
  "ml-IN": "നമസ്കാരം, ഞാൻ നിങ്ങളുടെ മെഡിക്കൽ അസിസ്റ്റന്റാണ്. ഇന്ന് സുഖമാണോ?",
  "bn-IN": "নমস্কার, আমি আপনার চিকিৎসা সহকারী। আজ আপনি কেমন আছেন?",
  "mr-IN": "नमस्कार, मी तुमची वैद्यकीय सहाय्यक आहे. आज तुम्हाला कसं वाटतंय?",
  "gu-IN": "નમસ્તે, હું તમારી તબીબી સહાયક છું. આજે તમે કેમ છો?",
  "pa-IN": "ਸਤ ਸ੍ਰੀ ਅਕਾਲ, ਮੈਂ ਤੁਹਾਡੀ ਮੈਡੀਕਲ ਸਹਾਇਕ ਹਾਂ। ਅੱਜ ਤੁਸੀਂ ਕਿਵੇਂ ਹੋ?",
  "od-IN": "ନମସ୍କାର, ମୁଁ ଆପଣଙ୍କ ଚିକିତ୍ସା ସହାୟକ। ଆଜି ଆପଣ କେମିତି ଅଛନ୍ତି?",
};

function Registration({ patient, setPatient, lang, setLang, setErr }) {
  const [testing, setTesting] = useState(false);
  const [engine, setEngine] = useState("");
  const audioRef = useRef(null);
  const f = (k, v) => setPatient({ ...patient, [k]: v });
  const l = getLang(lang);

  const SAMPLES = [
    { label: "Depression (English)",     name: "Rahul Sharma",      mrn: "PT-1001", age: "28", sex: "Male",   lang: "en-IN" },
    { label: "Substance Use (Hindi)",    name: "Amit Patel",        mrn: "PT-1002", age: "45", sex: "Male",   lang: "hi-IN" },
    { label: "Psychosis (Tamil)",        name: "Karthik Raj",       mrn: "PT-1003", age: "29", sex: "Male",   lang: "ta-IN" },
    { label: "Anxiety/Panic (Telugu)",   name: "Srinivas Reddy",    mrn: "PT-1004", age: "34", sex: "Male",   lang: "te-IN" },
    { label: "OCD (Kannada)",            name: "Priya Gowda",       mrn: "PT-1005", age: "25", sex: "Female", lang: "kn-IN" },
    { label: "Bipolar (Bengali)",        name: "Ananya Chatterjee", mrn: "PT-1006", age: "31", sex: "Female", lang: "bn-IN" },
    { label: "PTSD (Marathi)",           name: "Sneha Deshmukh",    mrn: "PT-1007", age: "42", sex: "Female", lang: "mr-IN" },
    { label: "Trauma/Mixed (Malayalam)", name: "Arjun Menon",       mrn: "PT-1008", age: "38", sex: "Male",   lang: "ml-IN" },
  ];

  const testVoice = async () => {
    setTesting(true); setErr(""); setEngine("");
    try {
      const out = await speak(GREETINGS[lang] || "Hello, I am your medical assistant. How are you feeling today?", lang);
      setEngine(out.engine);
      if (audioRef.current) { audioRef.current.src = out.url; await audioRef.current.play(); }
    } catch (e) { setErr(e.message); }
    finally { setTesting(false); }
  };

  return (
    <Card title="1 · Patient Registration" sub="Session-only. Nothing is written to disk.">
      <audio ref={audioRef} hidden />
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
        <Field label="Full name *"><input style={inp} value={patient.name}
          onChange={(e) => f("name", e.target.value)} placeholder="Patient name" /></Field>
        <Field label="Medical record no."><input style={inp} value={patient.mrn}
          onChange={(e) => f("mrn", e.target.value)} placeholder="Optional" /></Field>
        <Field label="Age *"><input style={inp} type="number" value={patient.age}
          onChange={(e) => f("age", e.target.value)} placeholder="Years" /></Field>
        <Field label="Sex *"><select style={inp} value={patient.sex}
          onChange={(e) => f("sex", e.target.value)}>
          <option value="">Select…</option><option>Female</option><option>Male</option>
          <option>Other</option><option>Prefer not to say</option></select></Field>
        <Field label="Preferred Language *">
          <select style={inp} value={lang} onChange={(e) => { setLang(e.target.value); setEngine(""); }}>
            <optgroup label="Sarvam — native Indic voices">
              {LANGUAGES.filter((x) => x.engine === "sarvam").map((x) =>
                <option key={x.code} value={x.code}>{x.name}</option>)}
            </optgroup>
            <optgroup label="OpenAI voices">
              {LANGUAGES.filter((x) => x.engine === "openai").map((x) =>
                <option key={x.code} value={x.code}>{x.name}</option>)}
            </optgroup>
          </select>
        </Field>
        <div style={{ alignSelf: "end" }}>
          <button onClick={testVoice} disabled={testing}
            style={{ ...btn(testing ? "disabled" : "ghost"), width: "100%" }}>
            {testing ? "Loading…" : `🔊 Test ${l.langEn} voice`}</button>
        </div>
      </div>

      <div style={{ marginTop: 14, padding: "10px 14px", borderRadius: 9,
        background: l.engine === "sarvam" ? C.moodBg : C.mixedBg,
        border: `1px solid ${l.engine === "sarvam" ? C.mood : C.mixed}`, fontSize: 12.5, color: C.slate }}>
        {l.engine === "sarvam"
          ? <><b style={{ color: C.mood }}>Sarvam Bulbul v2</b> will speak {l.langEn}, and Saarika v2.5 will transcribe it. Both are trained on native Indian speakers.</>
          : <><b style={{ color: C.mixed }}>OpenAI gpt-4o-mini-tts</b> will speak {l.langEn}, Whisper will transcribe.</>}
        {engine && <div style={{ marginTop: 5, color: C.mist }}>Last test served by <code>{engine}</code></div>}
      </div>

      <div style={{ marginTop: 24, paddingTop: 16, borderTop: `1px solid ${C.line}` }}>
        <Field label="Quick Load Sample Patient">
          <select style={inp} defaultValue="" onChange={(e) => {
            if (!e.target.value) return;
            const s = SAMPLES[+e.target.value];
            setPatient({ name: s.name, mrn: s.mrn, age: s.age, sex: s.sex });
            setLang(s.lang); setEngine("");
            e.target.value = "";
          }}>
            <option value="">Select a sample patient…</option>
            {SAMPLES.map((s, i) => <option key={s.mrn} value={i}>{s.label} — {s.name}</option>)}
          </select>
        </Field>
      </div>
    </Card>
  );
}

/* ========================= STEP 2: VOICE INTAKE ========================= */
function VoiceIntake({ convo, setConvo, patient, lang, setErr, escalated, setEscalated }) {
  const [liveMode, setLiveMode] = useState(false);
  const [listening, setListening] = useState(false);
  const [level, setLevel] = useState(0);
  const [busy, setBusy] = useState("");
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [typed, setTyped] = useState("");
  const [done, setDone] = useState(false);

  const audioRef = useRef(null);
  const endRef = useRef(null);
  const recRef = useRef(null);
  const liveRef = useRef(false);
  const busyRef = useRef("");
  const convoRef = useRef(convo);
  const l = getLang(lang);

  useEffect(() => { liveRef.current = liveMode; }, [liveMode]);
  useEffect(() => { busyRef.current = busy; }, [busy]);
  useEffect(() => { convoRef.current = convo; }, [convo]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [convo, busy]);
  useEffect(() => () => { recRef.current?.abort(); audioRef.current?.pause(); }, []);

  const setBusyBoth = (v) => { setBusy(v); busyRef.current = v; };

  const listen = useCallback(async () => {
    if (busyRef.current || recRef.current) return;
    const rec = createRecorder({
      onLevel: setLevel,
      onStop: async (blob) => {
        recRef.current = null; setListening(false); setLevel(0);
        if (!blob) { if (liveRef.current) setTimeout(listen, 300); return; }
        setBusyBoth("transcribing");
        try {
          const text = await transcribe(blob, lang);
          if (!text?.trim()) { setBusyBoth(""); if (liveRef.current) setTimeout(listen, 200); return; }
          await runTurn(text.trim());
        } catch (e) { setErr(e.message); setBusyBoth(""); }
      },
    });
    recRef.current = rec;
    try { await rec.start(); setListening(true); }
    catch (e) { recRef.current = null; setErr(`Microphone blocked: ${e.message}`); setListening(false); }
    // eslint-disable-next-line
  }, [lang]);

  const stopListening = () => { recRef.current?.abort(); recRef.current = null; setListening(false); setLevel(0); };

  const runTurn = async (text) => {
    setBusyBoth("thinking"); setErr("");
    const next = [...convoRef.current, { role: "user", content: text }];
    setConvo(next); convoRef.current = next;
    try {
      const risk = await detectRisk(next.slice(-3));
      if (risk?.halt) {
        setEscalated(true);
        setDone(true);
        liveRef.current = false;
        setLiveMode(false);
        setBusyBoth("");
        return;
      }

      const r = await chat([{ role: "system", content: makeIntakeSys(lang) }, ...convoRef.current], { json: true, moduleName: "mindbalance" });
      const updated = [...convoRef.current, { role: "assistant", content: r.reply, english: r.english_translation }];
      setConvo(updated); convoRef.current = updated;
      if (r.escalate) setEscalated(true);
      if (r.complete) { setDone(true); liveRef.current = false; setLiveMode(false); }

      const resume = () => {
        setBusyBoth("");
        if (liveRef.current && !r.complete) setTimeout(listen, 250);
      };

      if (autoSpeak) {
        setBusyBoth("speaking");
        try {
          const out = await speak(r.reply, lang, patient.sex === "Male" ? "male" : "female");
          if (audioRef.current) {
            audioRef.current.src = out.url;
            audioRef.current.onended = resume;
            audioRef.current.onerror = resume;
            await audioRef.current.play().catch(resume);
          } else resume();
        } catch (e) { setErr(e.message); resume(); }
      } else resume();
    } catch (e) { setErr(e.message); setBusyBoth(""); }
  };

  const start = async () => {
    setLiveMode(true); liveRef.current = true;
    await runTurn(`Patient: ${patient.name}, ${patient.age}, ${patient.sex}. Begin the intake in ${l.langEn} with a brief warm greeting and your first question.`);
  };

  const toggleLive = () => {
    if (liveMode || listening) { stopListening(); setLiveMode(false); liveRef.current = false; }
    else { setLiveMode(true); liveRef.current = true; if (!busyRef.current) listen(); }
  };

  const replay = async (text) => {
    try {
      const out = await speak(text, lang, patient.sex === "Male" ? "male" : "female");
      if (audioRef.current) { audioRef.current.src = out.url; audioRef.current.play(); }
    } catch (e) { setErr(e.message); }
  };

  const upload = async (file) => {
    if (!file) return;
    setBusyBoth("transcribing"); setErr("");
    try { const t = await transcribe(file, lang); await runTurn(t); }
    catch (e) { setErr(e.message); setBusyBoth(""); }
  };

  const turns = convo.filter((m) => m.role === "user").length;

  return (
    <Card title="2 · Live Voice Clinical History"
      sub={`Hands-free conversation in ${l.langEn} — records, transcribes with ${l.engine === "sarvam" ? "Saarika" : "Whisper"}, replies automatically.`}>
      <audio ref={audioRef} hidden />

      {escalated && <div style={{ background: C.psyBg, border: `2px solid ${C.psychosis}`,
        borderRadius: 10, padding: 14, marginBottom: 16, fontSize: 13.5 }}>
        <b style={{ color: C.psychosis }}>⚠ Risk content detected.</b> The assistant has stopped probing.
        Bring in a clinician before the safety screen. If there is immediate danger, contact emergency
        services or call <b>14416</b> (India, Tele-MANAS) / <b>988</b> (US).
      </div>}

      {convo.length === 0 ? (
        <div style={{ textAlign: "center", padding: "40px 20px" }}>
          <div style={{ fontSize: 40, marginBottom: 12 }}>🎙</div>
          <div style={{ fontWeight: 600, marginBottom: 6 }}>Ready to begin the interview</div>
          <div style={{ fontSize: 13, color: C.mist, maxWidth: 400, margin: "0 auto 20px" }}>
            The assistant will greet {patient.name || "the patient"} and conduct a
            <b> live voice conversation in {l.langEn}</b>. Speak naturally — it detects when you stop.</div>
          <button onClick={start} disabled={!!busy} style={btn(busy ? "disabled" : "primary")}>
            {busy ? "Starting…" : "🎙  Start live conversation"}</button>
        </div>
      ) : (
        <>
          <div style={{ maxHeight: 380, overflowY: "auto", border: `1px solid ${C.line}`, borderRadius: 12,
            padding: 14, background: C.paper, marginBottom: 16, direction: l.rtl ? "rtl" : "ltr" }}>
            {convo.map((m, i) => (
              <div key={i} style={{ display: "flex", justifyContent: m.role === "user" ? "flex-end" : "flex-start", marginBottom: 10 }}>
                <div style={{ maxWidth: "78%", padding: "10px 14px", borderRadius: 14, fontSize: 14, lineHeight: 1.6,
                  background: m.role === "user" ? C.common : "#fff",
                  color: m.role === "user" ? "#fff" : C.ink,
                  border: m.role === "user" ? "none" : `1px solid ${C.line}` }}>
                  {m.content}
                  {l.langEn !== "English" && m.english && <div style={{ fontSize: 11.5, color: m.role === "user" ? "#e0e7ff" : C.mist, marginTop: 4 }}>{m.english}</div>}
                  {m.role === "assistant" && (
                    <button onClick={() => replay(m.content)} title="Replay"
                      style={{ border: "none", background: "none", marginInlineStart: 8, color: C.mist, fontSize: 12 }}>🔊</button>
                  )}
                </div>
              </div>
            ))}
            {busy && <div style={{ fontSize: 12.5, color: C.mist, fontStyle: "italic" }}>
              {busy === "thinking" ? "Assistant is thinking…" : busy === "transcribing" ? "Transcribing…" : "Speaking…"}</div>}
            <div ref={endRef} />
          </div>

          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
            <button onClick={toggleLive}
              style={{ width: 80, height: 80, borderRadius: "50%", border: "none",
                background: listening ? C.live : liveMode ? C.common : "#dde3ea", color: "#fff", fontSize: 30,
                animation: listening ? "pulse 1.2s infinite" : "none",
                boxShadow: listening ? `0 0 0 ${8 + level * 40}px ${C.live}18` : liveMode ? `0 0 0 6px ${C.common}22` : "none",
                transition: "background .3s, box-shadow .12s" }}>
              {listening ? "●" : "🎙"}</button>
            <div style={{ fontSize: 13, color: listening ? C.live : liveMode ? C.mood : C.mist,
              fontWeight: listening || liveMode ? 700 : 400 }}>
              {listening ? `Recording — speak in ${l.langEn}, pause when done`
                : busy === "transcribing" ? "Transcribing…"
                : busy === "thinking" ? "Processing your answer…"
                : busy === "speaking" ? "AI is speaking…"
                : liveMode ? "Live mode — waiting…" : "Tap to enable live mode"}</div>
            <div style={{ fontSize: 11.5, color: C.mist }}>{turns} / 10 patient responses</div>
          </div>

          <div style={{ marginTop: 18, paddingTop: 16, borderTop: `1px solid ${C.line}` }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 10 }}>
              <input style={{ ...inp, flex: 1, direction: l.rtl ? "rtl" : "ltr" }} value={typed}
                placeholder="…or type the answer" onChange={(e) => setTyped(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && typed && !busy) { runTurn(typed); setTyped(""); } }} />
              <button onClick={() => { runTurn(typed); setTyped(""); }} disabled={!typed || !!busy}
                style={btn(typed && !busy ? "primary" : "disabled")}>Send</button>
            </div>
            <div style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap", fontSize: 12.5, color: C.mist }}>
              <label style={{ display: "flex", gap: 6, alignItems: "center", cursor: "pointer" }}>
                <input type="checkbox" checked={autoSpeak} onChange={(e) => setAutoSpeak(e.target.checked)} />
                Speak replies aloud</label>
              <label style={{ cursor: "pointer", color: C.common, fontWeight: 600 }}>
                Upload audio instead
                <input type="file" accept="audio/*" hidden onChange={(e) => upload(e.target.files[0])} /></label>
              {done && <span style={{ color: C.mood, fontWeight: 700 }}>✓ Intake complete</span>}
            </div>
          </div>
        </>
      )}
    </Card>
  );
}

/* ========================= STEP 3: AI ANALYSIS ========================= */
function Analysis({ convo, extracted, setExtracted, setScreens, lang, setErr }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const run = async () => {
    setBusy(true); setFailed(false); setErr("");
    try {
      const transcript = convo.map((m) => `${m.role === "user" ? "PATIENT" : "ASSISTANT"}: ${m.content}`).join("\n");
      const r = await fetch(`${API}/api/extract`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transcript, language: getLang(lang).langEn }),
      });
      if (!r.ok) throw new Error(`Extract ${r.status}: ${(await r.text()).slice(0, 160)}`);
      const json = await r.json();
      setExtracted(json);
      const valid = Array.isArray(json.screens) ? json.screens.filter((s) => ALL_CONDITIONS.some((c) => c.id === s)) : [];
      setScreens([...new Set([...(valid.length ? valid : ["depression", "anxiety"]), "suicide"])]);
    } catch (e) { setErr(e.message); setFailed(true); }
    finally { setBusy(false); }
  };

  useEffect(() => { if (!extracted && convo.length) run(); /* eslint-disable-next-line */ }, []);

  if (busy || !extracted) return (
    <Card title="3 · AI History Analysis" sub="GPT-4o is parsing the transcript.">
      <div style={{ textAlign: "center", padding: 50 }}>
        {busy && <div style={{ width: 34, height: 34, border: `3px solid ${C.line}`, borderTopColor: C.common,
          borderRadius: "50%", animation: "spin .8s linear infinite", margin: "0 auto 14px" }} />}
        <div style={{ color: C.mist, fontSize: 13.5 }}>
          {busy ? "Extracting structured history…" : failed ? "Analysis failed." : "Ready to analyze."}</div>
        {!busy && <button onClick={run} style={{ ...btn("primary"), marginTop: 16 }}>Run analysis</button>}
      </div>
    </Card>
  );

  const D = [["Presenting complaint", extracted.presenting], ["History of present illness", extracted.hpi],
    ["Past psychiatric history", extracted.pastPsych], ["Family history", extracted.family],
    ["Substance use history", extracted.substance], ["Medical history", extracted.medical],
    ["Functioning", extracted.functioning], ["Mental status clues", extracted.mentalStatus]];

  return (
    <Card title="3 · AI History Analysis" sub="Structured extraction from the spoken intake.">
      <div style={{ display: "grid", gridTemplateColumns: "1.15fr 1fr", gap: 24 }}>
        <div>
          <div style={{ fontWeight: 600, marginBottom: 10, fontSize: 14 }}>History domains</div>
          {D.map(([k, v]) => (
            <div key={k} style={{ padding: "8px 0", borderBottom: `1px dashed ${C.line}` }}>
              <div style={{ fontSize: 11, color: C.mist, textTransform: "uppercase", letterSpacing: 0.6, marginBottom: 2 }}>
                <span style={{ color: v ? C.mood : "#ccd4de", marginRight: 5 }}>{v ? "✓" : "○"}</span>{k}</div>
              <div style={{ fontSize: 13.5, color: v ? C.slate : "#b8c2ce" }}>{v || "Not covered"}</div>
            </div>
          ))}
        </div>
        <div>
          <div style={{ fontWeight: 600, marginBottom: 10, fontSize: 14 }}>Symptoms identified</div>
          {[["mood", "Mood / Anxiety", C.mood], ["psychosis", "Psychosis / Mania", C.psychosis],
            ["mixed", "Other / Mixed", C.mixed]].map(([k, label, col]) => {
            const list = extracted.symptoms?.[k] || [];
            return (
              <div key={k} style={{ marginBottom: 12 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: col, letterSpacing: 0.8,
                  textTransform: "uppercase", marginBottom: 5 }}>{label}</div>
                {list.length ? (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                    {list.map((s) => <span key={s} style={{ fontSize: 12, padding: "3px 9px",
                      borderRadius: 12, background: col + "18", color: col }}>{s}</span>)}
                  </div>
                ) : <span style={{ fontSize: 12.5, color: "#b8c2ce" }}>None identified</span>}
              </div>
            );
          })}

          {!!extracted.redFlags?.length && (
            <div style={{ background: C.psyBg, border: `1px solid ${C.psychosis}`, borderRadius: 9,
              padding: 11, margin: "12px 0", fontSize: 12.5 }}>
              <b style={{ color: C.psychosis }}>Red flags</b>
              <ul style={{ margin: "5px 0 0", paddingLeft: 17, color: C.slate }}>
                {extracted.redFlags.map((f) => <li key={f}>{f}</li>)}</ul>
            </div>
          )}

          <div style={{ padding: 14, borderRadius: 11, background: C.paper, border: `1px solid ${C.line}`, marginTop: 12 }}>
            <div style={{ fontSize: 11, color: C.mist, textTransform: "uppercase", letterSpacing: 0.8, marginBottom: 4 }}>
              AI Reasoning</div>
            <div style={{ fontSize: 12.5, color: C.slate, marginBottom: 8 }}>{extracted.reasoning}</div>
            <div style={{ fontSize: 11.5, color: C.mist }}>Model confidence {Math.round((extracted.confidence || 0) * 100)}%</div>
          </div>
          <button onClick={run} style={{ ...btn("ghost"), marginTop: 10, fontSize: 12.5, padding: "7px 14px" }}>
            Re-run analysis</button>
        </div>
      </div>
      <Note>Decision support only. A clinician confirms the pathway next.</Note>
    </Card>
  );
}

/* ======================= STEP 4: STRATIFICATION ======================= */
function Stratify({ extracted, screens, setScreens }) {
  const toggle = (id) => {
    if (id === "suicide") return;
    setScreens((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]);
  };
  const est = screens.map((id) => ALL_CONDITIONS.find((c) => c.id === id)).filter(Boolean)
    .reduce((n, c) => n + c.instrument.items.length, 0);

  return (
    <Card title="4 · Protocol Routing" sub="Confirm which instruments to administer.">
      <div style={{ marginBottom: 16, fontSize: 13.5, padding: 12, background: C.paper,
        borderRadius: 9, borderLeft: `3px solid ${C.common}` }}>
        <b>AI's reasoning:</b> {extracted?.reasoning || "—"}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
        {ALL_CONDITIONS.map((c) => {
          const on = screens.includes(c.id);
          const sug = extracted?.screens?.includes(c.id);
          const locked = c.id === "suicide";
          return (
            <button key={c.id} onClick={() => toggle(c.id)} style={{ textAlign: "left", padding: "16px 20px",
              borderRadius: 12, background: on ? c.bg : "#fff", border: `2px solid ${on ? c.col : C.line}`,
              position: "relative", display: "flex", justifyContent: "space-between", alignItems: "center",
              cursor: locked ? "default" : "pointer" }}>
              {sug && !locked && <span style={{ position: "absolute", top: -9, left: 12, background: c.col,
                color: "#fff", fontSize: 9.5, fontWeight: 700, padding: "2px 8px", borderRadius: 10,
                letterSpacing: 0.5 }}>SUGGESTED</span>}
              {locked && <span style={{ position: "absolute", top: -9, left: 12, background: C.ink,
                color: "#fff", fontSize: 9.5, fontWeight: 700, padding: "2px 8px", borderRadius: 10,
                letterSpacing: 0.5 }}>ALWAYS ON</span>}
              <div>
                <div style={{ fontWeight: 700, color: c.col, fontSize: 14.5 }}>{c.label}</div>
                <div style={{ fontSize: 12, color: C.mist, marginTop: 4 }}>
                  {c.instrument.id} · {c.instrument.items.length} items
                  {c.instrument.clinicianOnly && " · 🔒 clinician"}</div>
              </div>
              <div style={{ width: 20, height: 20, borderRadius: "50%", border: `2px solid ${on ? c.col : C.line}`,
                background: on ? c.col : "transparent", color: "#fff", display: "grid", placeItems: "center",
                fontSize: 12 }}>{on && "✓"}</div>
            </button>
          );
        })}
      </div>
      <Note>The <b>C-SSRS</b> suicide screen is included for all pathways.
        Selected battery: <b>{screens.length} instruments · ~{est} items</b>.</Note>
    </Card>
  );
}

/* ======================= STEP 5: QUESTIONNAIRES ======================= */
function Questionnaires({ instruments, responses, setResponses, clinicianPresent, lang, setClinicianPresent, setErr }) {
  const [active, setActive] = useState(0);
  const [voiceMode, setVoiceMode] = useState(false);
  const [cursor, setCursor] = useState(0);
  const [busy, setBusy] = useState("");
  const [listening, setListening] = useState(false);
  const [level, setLevel] = useState(0);
  const [translated, setTranslated] = useState({});

  const audioRef = useRef(null);
  const recRef = useRef(null);
  const busyRef = useRef("");
  const voiceRef = useRef(false);
  const cursorRef = useRef(0);
  const l = getLang(lang);

  useEffect(() => { busyRef.current = busy; }, [busy]);
  useEffect(() => { voiceRef.current = voiceMode; }, [voiceMode]);
  useEffect(() => { cursorRef.current = cursor; }, [cursor]);
  useEffect(() => () => { recRef.current?.abort(); audioRef.current?.pause(); }, []);

  const inst = instruments[Math.min(active, instruments.length - 1)];
  const arr = responses[inst.id] || [];
  const locked = inst.clinicianOnly && !clinicianPresent;

  const set = (id, i, v) => setResponses((r) => {
    const a = [...(r[id] || [])]; a[i] = v; return { ...r, [id]: a };
  });

  useEffect(() => {
    if (l.langEn === "English" || translated[inst.id]) return;
    let cancelled = false;
    (async () => {
      try {
        const r = await chat([
          { role: "system", content:
            `Translate this clinical questionnaire into ${l.langEn}. Keep clinical meaning exact, use plain natural spoken ${l.langEn}. Respond ONLY with JSON: {"intro":"","items":["..."],"scale":["..."]} preserving array order and length.` },
          { role: "user", content: JSON.stringify({ intro: inst.intro, items: inst.items, scale: inst.scale.map((s) => s.label) }) },
        ], { json: true, temp: 0.2 });
        if (!cancelled && r.items?.length === inst.items.length) setTranslated((t) => ({ ...t, [inst.id]: r }));
      } catch (_) {}
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line
  }, [inst.id, lang]);

  const T = translated[inst.id];
  const itemText = (i) => T?.items?.[i] || inst.items[i];
  const scaleLabel = (i) => T?.scale?.[i] || inst.scale[i].label;
  const introText = T?.intro || inst.intro;

  const stopListening = () => { recRef.current?.abort(); recRef.current = null; setListening(false); setLevel(0); };

  const listen = useCallback(async () => {
    if (busyRef.current || recRef.current || !voiceRef.current) return;
    const rec = createRecorder({
      silenceMs: 1200, maxMs: 15000, onLevel: setLevel,
      onStop: async (blob) => {
        recRef.current = null; setListening(false); setLevel(0);
        if (!blob) { if (voiceRef.current) setTimeout(listen, 300); return; }
        setBusy("mapping"); busyRef.current = "mapping";
        try {
          const text = await transcribe(blob, lang);
          if (text?.trim()) await mapAnswer(text.trim());
        } catch (e) { setErr(e.message); }
        finally { setBusy(""); busyRef.current = ""; }
      },
    });
    recRef.current = rec;
    try { await rec.start(); setListening(true); }
    catch (e) { recRef.current = null; setErr(`Microphone blocked: ${e.message}`); }
    // eslint-disable-next-line
  }, [lang]);

  const askAndListen = async (i) => {
    if (!voiceRef.current || locked) return;
    stopListening();
    try {
      const out = await speak(itemText(i), lang);
      if (audioRef.current) {
        audioRef.current.src = out.url;
        audioRef.current.onended = () => { if (voiceRef.current && !busyRef.current) listen(); };
        audioRef.current.onerror = () => { if (voiceRef.current) listen(); };
        await audioRef.current.play().catch(() => listen());
      }
    } catch (e) { setErr(e.message); if (voiceRef.current) listen(); }
  };

  useEffect(() => { if (voiceMode && !locked) askAndListen(cursor); /* eslint-disable-next-line */ },
    [cursor, voiceMode, active, T]);

  const mapAnswer = async (text) => {
    const i = cursorRef.current;
    try {
      const r = await chat([
        { role: "system", content:
`The patient answered in ${l.langEn}. Map the spoken answer to exactly ONE option.
Options: ${JSON.stringify(inst.scale.map((s, si) => ({ english: s.label, localized: scaleLabel(si), value: s.v })))}
Respond ONLY with JSON: {"value":<number>,"confidence":0-1}. If genuinely unclear: {"value":null}.` },
        { role: "user", content: `Question: "${itemText(i)}"\nAnswer: "${text}"` },
      ], { json: true, temp: 0 });
      if (r.value != null) {
        set(inst.id, i, r.value);
        if (i < inst.items.length - 1) setCursor(i + 1);
        else if (voiceRef.current) { voiceRef.current = false; setVoiceMode(false); }
      } else {
        setErr("Answer unclear — please select manually or repeat.");
        if (voiceRef.current) setTimeout(listen, 400);
      }
    } catch (e) { setErr(e.message); }
  };

  const answered = arr.filter((x) => x != null).length;

  return (
    <Card title="5 · Questionnaire Routing"
      sub={`Instruments for this pathway. Live voice in ${l.langEn} or manual entry.`}>
      <audio ref={audioRef} hidden />

      <div style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap" }}>
        {instruments.map((it, i) => {
          const a = responses[it.id] || [];
          const done = a.filter((x) => x != null).length === it.items.length;
          return (
            <button key={it.id} onClick={() => { setActive(i); setCursor(0); stopListening(); }} style={{
              padding: "8px 13px", borderRadius: 8, fontSize: 12.5, fontWeight: 600,
              border: `1.5px solid ${active === i ? C.common : C.line}`,
              background: active === i ? C.common : "#fff", color: active === i ? "#fff" : C.slate }}>
              {it.clinicianOnly && "🔒 "}{it.id}
              {done && <span style={{ marginLeft: 4, color: active === i ? "#c9f2d6" : C.mood }}>✓</span>}
            </button>
          );
        })}
      </div>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 4, gap: 12 }}>
        <div style={{ fontWeight: 700, fontSize: 15 }}>{inst.name}</div>
        {!locked && <label style={{ fontSize: 12.5, color: C.slate, display: "flex", gap: 6,
          alignItems: "center", cursor: "pointer", whiteSpace: "nowrap" }}>
          <input type="checkbox" checked={voiceMode} onChange={(e) => {
            setVoiceMode(e.target.checked); voiceRef.current = e.target.checked;
            setCursor(0); if (!e.target.checked) stopListening();
          }} />Live voice mode</label>}
      </div>
      <div style={{ fontSize: 12.5, color: C.mist, marginBottom: 16 }}>
        <div>{introText}</div>
        {l.langEn !== "English" && T && <div style={{ fontSize: 11.5, marginTop: 4 }}>{inst.intro}</div>}
        {l.langEn !== "English" && !T && <span style={{ marginLeft: 8, fontStyle: "italic" }}>· translating…</span>}
      </div>

      {locked ? (
        <div style={{ background: C.psyBg, border: `2px solid ${C.psychosis}`, borderRadius: 12,
          padding: 22, textAlign: "center" }}>
          <div style={{ fontSize: 30, marginBottom: 8 }}>🔒</div>
          <div style={{ fontWeight: 700, color: C.psychosis, marginBottom: 6 }}>Clinician-administered only</div>
          <div style={{ fontSize: 13, color: C.slate, maxWidth: 440, margin: "0 auto 16px", lineHeight: 1.55 }}>
            The {inst.id} must be asked by a person who can respond to what they hear. An automated voice
            cannot assess risk or intervene. Confirm a clinician is present before continuing.
          </div>
          <button onClick={() => setClinicianPresent(true)} style={btn("primary")}>
            A clinician is present — unlock</button>
        </div>
      ) : voiceMode ? (
        <div style={{ border: `1px solid ${C.line}`, borderRadius: 12, padding: 22, background: C.paper,
          textAlign: "center", direction: l.rtl ? "rtl" : "ltr" }}>
          <div style={{ fontSize: 11.5, color: C.mist, marginBottom: 6 }}>
            Question {cursor + 1} of {inst.items.length}</div>
          <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 4, minHeight: 44, lineHeight: 1.5 }}>
            {itemText(cursor)}</div>
          {l.langEn !== "English" && T && <div style={{ fontSize: 11.5, color: C.mist, marginBottom: 6 }}>
            {inst.items[cursor]}</div>}
          {inst.safetyItem === cursor && <div style={{ fontSize: 11.5, color: C.psychosis,
            fontWeight: 700, marginBottom: 8 }}>⚠ safety item</div>}
          <button onClick={() => askAndListen(cursor)} style={{ ...btn("ghost"), fontSize: 12,
            padding: "5px 12px", marginBottom: 16 }}>🔊 Repeat question</button>

          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
            <div style={{ width: 64, height: 64, borderRadius: "50%",
              background: listening ? C.live : busy ? "#dde3ea" : C.common,
              display: "grid", placeItems: "center", color: "#fff", fontSize: 24,
              animation: listening ? "pulse 1.2s infinite" : "none",
              boxShadow: listening ? `0 0 0 ${6 + level * 30}px ${C.live}18` : "none",
              transition: "box-shadow .12s" }}>
              {listening ? "●" : "🎙"}</div>
            <div style={{ fontSize: 12.5, color: listening ? C.live : C.mist, fontWeight: listening ? 700 : 400 }}>
              {busy === "mapping" ? "Interpreting answer…"
                : listening ? "Recording — answer naturally, then pause"
                : "Waiting for question to finish…"}</div>
          </div>

          <div style={{ marginTop: 16, paddingTop: 14, borderTop: `1px solid ${C.line}`,
            display: "flex", gap: 7, justifyContent: "center", flexWrap: "wrap" }}>
            {inst.scale.map((o, si) => (
              <button key={o.v} onClick={() => { set(inst.id, cursor, o.v); stopListening();
                if (cursor < inst.items.length - 1) setCursor((c) => c + 1); }}
                style={{ padding: "6px 12px", borderRadius: 8, fontSize: 12.5,
                  border: `1.5px solid ${arr[cursor] === o.v ? C.common : C.line}`,
                  background: arr[cursor] === o.v ? "#efeaf7" : "#fff",
                  color: arr[cursor] === o.v ? C.common : C.slate,
                  display: "flex", flexDirection: "column", alignItems: "center", gap: 2 }}>
                <div>{scaleLabel(si)}</div>
                {l.langEn !== "English" && T && <div style={{ fontSize: 10, opacity: 0.7 }}>{inst.scale[si].label}</div>}
              </button>
            ))}
          </div>
          <div style={{ marginTop: 12, display: "flex", justifyContent: "space-between" }}>
            <button onClick={() => { stopListening(); setCursor((c) => Math.max(0, c - 1)); }} disabled={!cursor}
              style={{ ...btn(cursor ? "ghost" : "dim"), fontSize: 12, padding: "6px 12px" }}>← Prev</button>
            <span style={{ fontSize: 12, color: C.mist, alignSelf: "center" }}>
              {answered}/{inst.items.length} answered</span>
            <button onClick={() => { stopListening(); setCursor((c) => Math.min(inst.items.length - 1, c + 1)); }}
              disabled={cursor >= inst.items.length - 1}
              style={{ ...btn(cursor < inst.items.length - 1 ? "ghost" : "dim"), fontSize: 12, padding: "6px 12px" }}>
              Skip →</button>
          </div>
        </div>
      ) : (
        <>
          {inst.items.map((q, i) => (
            <div key={i} style={{ padding: "11px 0", borderBottom: `1px solid ${C.line}` }}>
              <div style={{ marginBottom: 7, fontSize: 13.5, lineHeight: 1.55 }}>
                <span style={{ color: C.mist, marginRight: 6 }}>{i + 1}.</span>{itemText(i)}
                {inst.safetyItem === i && <span style={{ color: C.psychosis, fontSize: 10.5,
                  fontWeight: 700, marginLeft: 6 }}>⚠ SAFETY</span>}
                {l.langEn !== "English" && T && <div style={{ fontSize: 11.5, color: C.mist, marginLeft: 18 }}>{q}</div>}
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 7 }}>
                {inst.scale.map((o, si) => (
                  <button key={o.v} onClick={() => set(inst.id, i, o.v)} style={{
                    padding: "6px 12px", borderRadius: 8, fontSize: 12.5,
                    border: `1.5px solid ${arr[i] === o.v ? C.common : C.line}`,
                    background: arr[i] === o.v ? "#efeaf7" : "#fff",
                    color: arr[i] === o.v ? C.common : C.slate,
                    fontWeight: arr[i] === o.v ? 600 : 400,
                    display: "flex", flexDirection: "column", alignItems: "center", gap: 2 }}>
                    <div>{scaleLabel(si)}</div>
                    {l.langEn !== "English" && T && <div style={{ fontSize: 10, opacity: 0.7, fontWeight: 400 }}>{inst.scale[si].label}</div>}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <div style={{ marginTop: 12, fontSize: 12.5, color: answered === inst.items.length ? C.mood : C.mist }}>
            {answered}/{inst.items.length} answered{answered === inst.items.length && " · complete ✓"}</div>
        </>
      )}
    </Card>
  );
}

/* ========================= STEP 6: SCORING ========================= */
function Scoring({ scored, escalation }) {
  return (
    <Card title="6 · DSM-5 Symptom Mapping & Severity Scoring"
      sub="Scores computed deterministically from validated cut-offs — not model-generated.">
      <div style={{ display: "grid", gap: 13 }}>
        {scored.map(({ inst, total, severity }) => {
          const col = ALL_CONDITIONS.find((c) => c.instrument.id === inst.id)?.col || C.mood;
          return (
            <div key={inst.id} style={{ border: `1px solid ${C.line}`, borderRadius: 12, padding: 15 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
                <div style={{ fontWeight: 700, fontSize: 14 }}>{inst.id}
                  <span style={{ color: C.mist, fontWeight: 400, fontSize: 12.5 }}> · {inst.target}</span></div>
                <div><span style={{ fontSize: 23, fontWeight: 800, color: col }}>{total}</span>
                  <span style={{ color: C.mist, fontSize: 12.5 }}> / {inst.max}</span></div>
              </div>
              <div style={{ height: 8, background: C.line, borderRadius: 5, margin: "9px 0", overflow: "hidden" }}>
                <div style={{ width: `${Math.min(100, (total / inst.max) * 100)}%`, height: "100%",
                  background: col, transition: "width .4s" }} /></div>
              <Badge color={col}>{severity}</Badge>
            </div>
          );
        })}
      </div>

      <div style={{ marginTop: 18, background: escalation.bg, border: `2px solid ${escalation.col}`,
        borderRadius: 12, padding: 16 }}>
        <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: 1, color: escalation.col,
          textTransform: "uppercase", marginBottom: 6 }}>Computed escalation · {escalation.level}</div>
        <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, color: C.slate }}>
          {escalation.reasons.map((r, i) => <li key={i} style={{ marginBottom: 2 }}>{r}</li>)}
        </ul>
      </div>

      <Note>Cut-offs: PHQ-9 5/10/15/20 · GAD-7 5/10/15 · PCL-5 ≥38 · MDQ ≥7 · AUDIT 8/16/20 ·
        DAST-10 3/6 · Y-BOCS 8/16/24/32 · BPRS 19/37/54 · C-SSRS by item endorsement.</Note>
    </Card>
  );
}

/* ===================== STEP 7: RECOMMENDATION ===================== */
function Recommendation({ escalation, scored, patient, screens, extracted, lang, convo, aiSummary, setAiSummary, setErr }) {
  const [busy, setBusy] = useState(false);
  const e = escalation;

  const gen = async () => {
    setBusy(true); setErr("");
    try {
      const r = await fetch(`${API}/api/summary`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patient: { age: patient.age, sex: patient.sex, language: getLang(lang).langEn },
          history: extracted,
          scores: scored.map((s) => ({ instrument: s.inst.id, domain: s.inst.target,
            score: s.total, max: s.inst.max, severity: s.severity })),
          escalation: { level: e.level, reasons: e.reasons },
        }),
      });
      if (!r.ok) throw new Error(`Summary ${r.status}: ${(await r.text()).slice(0, 160)}`);
      const json = await r.json();
      setAiSummary(json);
    } catch (err) { setErr(err.message); }
    finally { setBusy(false); }
  };
  useEffect(() => { if (!aiSummary) gen(); /* eslint-disable-next-line */ }, []);

  const buildReport = () => [
    "MENTAL HEALTH TRIAGE SUMMARY", "=".repeat(46),
    `Patient: ${patient.name}   Age/Sex: ${patient.age} / ${patient.sex}   MRN: ${patient.mrn || "—"}`,
    `Interview language: ${getLang(lang).langEn}`,
    `Date: ${new Date().toLocaleString()}`,
    `Screens: ${screens.join(", ")}`,
    "", `ESCALATION: ${e.level} — ${e.action}`, ...e.reasons.map((r) => `  · ${r}`),
    "", "SCORES", ...scored.map((s) => `  ${s.inst.id.padEnd(9)} ${String(s.total).padStart(3)}/${s.inst.max}  (${s.severity})`),
    "", "SUMMARY", aiSummary?.summary || "—",
    "", "INTERPRETATION", aiSummary?.interpretation || "—",
    "", "DSM-5 MAPPING", ...(aiSummary?.dsm5 || []).map((d) => `  - ${d.criteria}: ${d.evidence}`),
    "", "DIFFERENTIALS", ...(aiSummary?.differentials || []).map((d) => `  - ${d}`),
    "", "RECOMMENDATIONS", ...(aiSummary?.recommendations || []).map((d) => `  - ${d}`),
    "", "TRANSCRIPT", ...convo.map((m) => `${m.role === "user" ? "PATIENT" : "ASSISTANT"}: ${m.content}`),
    "", "=".repeat(46), "AI-generated decision support. Requires psychiatrist review.",
  ].join("\n");

  const download = (content, ext, type) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([content], { type }));
    a.download = `triage-${(patient.name || "patient").replace(/\s+/g, "-")}.${ext}`;
    a.click(); URL.revokeObjectURL(a.href);
  };

  return (
    <>
      <div style={{ background: e.bg, border: `2px solid ${e.col}`, borderRadius: 14, padding: 22, marginTop: 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 6 }}>
          <span style={{ width: 11, height: 11, borderRadius: "50%", background: e.col }} />
          <span style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: 1, color: e.col,
            textTransform: "uppercase" }}>Risk Escalation · {e.level}</span>
        </div>
        <div style={{ fontSize: 21, fontWeight: 800, color: e.col, marginBottom: 4 }}>{e.action}</div>
        <div style={{ color: C.slate, marginBottom: 9, fontSize: 14 }}>{e.detail}</div>
        <div style={{ fontSize: 12.5, color: C.mist, marginBottom: 4 }}>Triggered by:</div>
        <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, color: C.slate }}>
          {e.reasons.map((r, i) => <li key={i} style={{ marginBottom: 2 }}>{r}</li>)}
        </ul>
      </div>

      <Card title="7 · Clinical Recommendation" sub="AI-drafted summary for psychiatrist review.">
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, fontSize: 13.5, marginBottom: 16 }}>
          <KV k="Patient" v={patient.name || "—"} />
          <KV k="Age / Sex" v={`${patient.age || "—"} · ${patient.sex || "—"}`} />
          <KV k="MRN" v={patient.mrn || "—"} />
          <KV k="Language" v={getLang(lang).langEn} />
          <KV k="Screens" v={screens.join(", ") || "—"} />
          <KV k="Date" v={new Date().toLocaleDateString()} />
        </div>

        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5, marginBottom: 18 }}>
          <thead><tr style={{ textAlign: "left", color: C.mist, fontSize: 11.5 }}>
            <th style={th}>Instrument</th><th style={th}>Domain</th><th style={th}>Score</th><th style={th}>Severity</th>
          </tr></thead>
          <tbody>{scored.map(({ inst, total, severity }) => (
            <tr key={inst.id} style={{ borderTop: `1px solid ${C.line}` }}>
              <td style={td}><b>{inst.id}</b></td><td style={td}>{inst.target}</td>
              <td style={td}>{total}/{inst.max}</td>
              <td style={td}><Badge small color={ALL_CONDITIONS.find((c) => c.instrument.id === inst.id)?.col || C.mood}>
                {severity}</Badge></td>
            </tr>))}</tbody>
        </table>

        {busy ? (
          <div style={{ textAlign: "center", padding: 30 }}>
            <div style={{ width: 28, height: 28, border: `3px solid ${C.line}`, borderTopColor: C.common,
              borderRadius: "50%", animation: "spin .8s linear infinite", margin: "0 auto 10px" }} />
            <div style={{ color: C.mist, fontSize: 13 }}>Drafting clinical summary…</div>
          </div>
        ) : aiSummary ? (
          <div style={{ display: "grid", gap: 16 }}>
            <Section title="Clinical summary">{aiSummary.summary}</Section>
            <Section title="Score interpretation">{aiSummary.interpretation}</Section>
            {!!aiSummary.dsm5?.length && (
              <div><SecTitle>DSM-5 symptom mapping</SecTitle>
                {aiSummary.dsm5.map((d, i) => (
                  <div key={i} style={{ padding: "8px 0", borderBottom: `1px dashed ${C.line}` }}>
                    <b style={{ fontSize: 13 }}>{d.criteria}</b>
                    <div style={{ fontSize: 12.5, color: C.slate }}>{d.evidence}</div>
                  </div>))}
              </div>)}
            {!!aiSummary.differentials?.length && (
              <div><SecTitle>Differentials to consider</SecTitle>
                <ul style={{ margin: "6px 0 0", paddingLeft: 18, fontSize: 13.5, color: C.slate }}>
                  {aiSummary.differentials.map((d) => <li key={d} style={{ marginBottom: 3 }}>{d}</li>)}</ul></div>)}
            {!!aiSummary.recommendations?.length && (
              <div><SecTitle>Recommendations</SecTitle>
                <ul style={{ margin: "6px 0 0", paddingLeft: 18, fontSize: 13.5, color: C.slate }}>
                  {aiSummary.recommendations.map((d) => <li key={d} style={{ marginBottom: 3 }}>{d}</li>)}</ul></div>)}
          </div>
        ) : null}

        <div style={{ display: "flex", gap: 9, marginTop: 18, flexWrap: "wrap" }}>
          <button onClick={gen} disabled={busy} style={btn(busy ? "disabled" : "ghost")}>Regenerate summary</button>
          <button onClick={() => download(buildReport(), "txt", "text/plain")} disabled={!aiSummary}
            style={btn(aiSummary ? "primary" : "disabled")}>Export .txt</button>
          <button onClick={() => download(JSON.stringify({
            patient, language: getLang(lang).langEn, timestamp: new Date().toISOString(), screens,
            escalation: { level: e.level, action: e.action, reasons: e.reasons },
            scores: scored.map((s) => ({ instrument: s.inst.id, target: s.inst.target, total: s.total,
              max: s.inst.max, severity: s.severity, responses: s.raw })),
            history: extracted, aiSummary, transcript: convo,
          }, null, 2), "json", "application/json")} disabled={!aiSummary}
            style={btn(aiSummary ? "ghost" : "disabled")}>Export .json</button>
          <button onClick={() => navigator.clipboard.writeText(buildReport()).catch(() => setErr("Clipboard blocked."))}
            disabled={!aiSummary} style={btn(aiSummary ? "ghost" : "disabled")}>Copy report</button>
          <button onClick={() => window.print()} style={btn("ghost")}>Print</button>
        </div>
        <Note>Findings forwarded to psychiatrist review. This tool supports clinical judgment; it does not replace it.</Note>
      </Card>

      <div style={{ background: C.psyBg, border: `1px solid ${C.psychosis}`, borderRadius: 10,
        padding: 13, marginTop: 12, fontSize: 12.5, color: C.slate }}>
        <b style={{ color: C.psychosis }}>Crisis note:</b> If a patient is in immediate danger, contact local
        emergency services. India: <b>Tele-MANAS 14416</b> or <b>AASRA 9820466726</b>. US: call or text <b>988</b>.
      </div>
    </>
  );
}

/* ========================= UI PRIMITIVES ========================= */
function Stepper({ steps, current }) {
  return (
    <div style={{ display: "flex", gap: 4, overflowX: "auto", paddingBottom: 4 }}>
      {steps.map((s, i) => (
        <div key={s} style={{ flex: "1 1 0", minWidth: 78 }}>
          <div style={{ height: 4, borderRadius: 3, background: i <= current ? C.common : C.line,
            marginBottom: 6, transition: "background .3s" }} />
          <div style={{ fontSize: 10.5, color: i === current ? C.ink : C.mist,
            fontWeight: i === current ? 700 : 400, whiteSpace: "nowrap" }}>{s}</div>
        </div>
      ))}
    </div>
  );
}
function Card({ title, sub, children }) {
  return (
    <div style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 16, padding: 24,
      marginTop: 16, boxShadow: "0 1px 2px rgba(20,30,50,.04)" }}>
      <div style={{ fontSize: 17.5, fontWeight: 700, letterSpacing: -0.3 }}>{title}</div>
      {sub && <div style={{ fontSize: 12.5, color: C.mist, marginTop: 4, marginBottom: 18 }}>{sub}</div>}
      {children}
    </div>
  );
}
function Field({ label, children }) {
  return (<label style={{ display: "block" }}>
    <div style={{ fontSize: 12.5, fontWeight: 600, color: C.slate, marginBottom: 6 }}>{label}</div>
    {children}</label>);
}
function KV({ k, v }) { return (<div><span style={{ color: C.mist }}>{k}: </span><b>{v}</b></div>); }
function SecTitle({ children }) {
  return (<div style={{ fontSize: 11, fontWeight: 700, color: C.mist, letterSpacing: 0.9,
    textTransform: "uppercase", marginBottom: 4 }}>{children}</div>);
}
function Section({ title, children }) {
  return (<div><SecTitle>{title}</SecTitle>
    <div style={{ fontSize: 13.5, color: C.slate, lineHeight: 1.6 }}>{children}</div></div>);
}
function Badge({ children, color, small }) {
  return (<span style={{ display: "inline-block", padding: small ? "2px 8px" : "4px 11px",
    borderRadius: 20, background: color + "1a", color, fontWeight: 700,
    fontSize: small ? 11.5 : 12.5 }}>{children}</span>);
}
function Note({ children }) {
  return (<div style={{ marginTop: 16, padding: "10px 14px", background: C.paper,
    borderLeft: `3px solid ${C.common}`, borderRadius: 6, fontSize: 12.5, color: C.slate, lineHeight: 1.5 }}>
    {children}</div>);
}
const inp = { width: "100%", padding: "10px 12px", border: `1.5px solid ${C.line}`, borderRadius: 9,
  fontSize: 13.5, color: C.ink, background: "#fff" };
const th = { padding: "7px 6px", fontWeight: 600 };
const td = { padding: "9px 6px" };
function btn(kind) {
  const b = { padding: "10px 19px", borderRadius: 10, fontSize: 13.5, fontWeight: 600, border: "none" };
  return {
    primary: { ...b, background: C.common, color: "#fff" },
    ghost: { ...b, background: "#fff", color: C.slate, border: `1.5px solid ${C.line}` },
    dim: { ...b, background: "#fff", color: "#c3ccd6", border: `1.5px solid ${C.line}` },
    disabled: { ...b, background: "#e7ebf0", color: "#a7b2bf" },
  }[kind];
}

createRoot(document.getElementById("root")).render(<StrictMode><App /></StrictMode>);