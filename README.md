# Voice Mental Health Triage

Multilingual voice-driven psychiatric screening.

- **Sarvam** — Bulbul v2 (TTS) + Saarika v2.5 (STT) for 11 Indian languages
- **OpenAI** — gpt-4o-mini-tts + Whisper for English/Spanish/French/German/Arabic/Chinese
- **GPT-4o** — intake conversation, history extraction, clinical summary

## Setup

```bash
# 1. Proxy (holds all API keys)
cd server
cp .env.example .env      # fill in OPENAI_KEY and SARVAM_KEY
npm install
npm run dev               # http://localhost:8787

# 2. Frontend (new terminal)
cd web
cp .env.example .env
npm install
npm run dev               # http://localhost:5173
```

## Keys

- OpenAI: https://platform.openai.com/api-keys
- Sarvam: https://dashboard.sarvam.ai

Both live only in `server/.env`. The browser never sees them.

## Flow

Setup → Registration → Voice Intake → AI Analysis → Stratification →
Questionnaires → Scoring → Recommendation

Instruments: PHQ-9, GAD-7, PDSS, Y-BOCS, PCL-5, MDQ, BPRS, AUDIT, DAST-10, C-SSRS.
Scores and escalation are computed deterministically from published cut-offs — the
model explains them but never calculates them.

## Not production-ready

No auth, no TLS, no consent capture, no audit log, no encryption at rest. The proxy
solves key exposure and nothing else. The clinician-unlock on C-SSRS/BPRS is a UI
convention, not a safeguard. Do not put real patient data through this.

Microphone access requires a secure context — `localhost` works, plain HTTP hosts do not.
Deploy over HTTPS.# mental-health-voice


Backend 

cd server
npm run dev

Frontend

cd web
npm run dev -- --host 0.0.0.0