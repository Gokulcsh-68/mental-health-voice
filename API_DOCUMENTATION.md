# Mental Health Voice Triage API Documentation

This document explains how to integrate the backend proxy in [server/server.js](server/server.js) into a mobile app.

## 1. Architecture overview

The application is designed as a proxy-first AI backend.

- The mobile app never sends provider secrets.
- The mobile app only calls the local backend proxy.
- The proxy stores `OPENAI_KEY` and `SARVAM_KEY` in [server/.env](server/.env).
- The proxy handles all request routing to OpenAI and Sarvam.

Recommended architecture:

1. Mobile app records voice or collects text.
2. Mobile app sends audio/text to the proxy endpoint.
3. Proxy calls OpenAI or Sarvam.
4. Proxy returns normalized JSON/audio data to the mobile app.

## 2. Base URL

### Local development

- Backend: `http://localhost:8787`

### Mobile device testing on the same network

If you want to test from a physical phone, use your machine’s LAN IP instead of localhost.

Example:

- `http://192.168.100.137:8787`

> Replace the IP with the machine’s actual network address.

## 3. Environment and security notes

### What the mobile app should do

- Store only the backend base URL.
- Send requests to the backend proxy.
- Show UI states for loading, error, and crisis escalation.

### What the mobile app should not do

- Never hardcode OpenAI keys.
- Never expose Sarvam keys.
- Never call OpenAI/Sarvam directly from the app.

### Production hardening required

This project is explicitly not production-ready. Before using real patient data, add:

- authentication
- TLS/HTTPS
- consent capture
- audit logs
- encryption at rest
- role-based access control
- clinician authorization for high-risk instruments

## 4. Request format

All JSON endpoints accept:

- `Content-Type: application/json`

Audio endpoints accept:

- `multipart/form-data`

All responses are JSON unless the endpoint returns binary audio.

## 5. Core API endpoints

---

## 5.1 Health check

### GET /api/health

Purpose:

- checks whether the backend proxy is reachable
- confirms whether OpenAI and Sarvam keys are configured on the server

### Example

```bash
curl http://localhost:8787/api/health
```

### Response

```json
{
  "ok": true,
  "openai": true,
  "sarvam": true,
  "sarvamLangs": ["hi-IN", "ta-IN", "te-IN", "kn-IN", "ml-IN", "bn-IN", "mr-IN", "gu-IN", "pa-IN", "od-IN", "en-IN"]
}
```

### Mobile usage

Use this endpoint on app startup to confirm the proxy is reachable before beginning the intake flow.

---

## 5.2 Chat conversation

### POST /api/chat

Purpose:

- generates the next interview assistant turn
- keeps the conversation in a structured prompt module flow

### Request body

```json
{
  "module": "mindbalance",
  "temperature": 0.3,
  "messages": [
    { "role": "user", "content": "I have had trouble sleeping for the past week." },
    { "role": "assistant", "content": "I’m sorry to hear that. What has been happening?" }
  ],
  "response_format": { "type": "json_object" }
}
```

### Fields

- `module` (optional): one of
  - `mindbalance`
  - `telegaruda`
  - `antenatal`
  - `petsync`
- `temperature` (optional): model randomness factor, usually `0.3`
- `messages`: full conversation history in a chat sequence
- `response_format` (optional): set to `{ "type": "json_object" }` when the model response must be structured

### Response

The model replies with OpenAI chat completion JSON. The endpoint returns the raw completion text body.

Example:

```json
{
  "choices": [
    {
      "message": {
        "content": "I’m sorry you’re dealing with that. Tell me a little more about what’s been happening."
      }
    }
  ]
}
```

### Mobile usage

Use this endpoint for:

- generating the next interview question
- continuing the module-driven interview loop
- keeping the conversation state on the mobile app

### Important note

The chat endpoint is the normal interview engine. It should be your first-choice endpoint for the conversational Q&A loop.

---

## 5.3 Text-to-speech playback

### POST /api/tts

Purpose:

- converts text into audible speech
- returns an audio file for playback in the mobile app

### Request body

```json
{
  "text": "I’m here with you, and I want to understand what you’re feeling.",
  "lang": "en-IN",
  "voice": "shimmer",
  "langEn": "English",
  "gender": "female"
}
```

### Fields

- `text`: text to speak
- `lang`: language code
- `voice`: preferred TTS voice identifier
- `langEn`: display language in English
- `gender`: `female` or `male`

### Response

The response is binary audio data.

- Content-Type: `audio/mpeg` for OpenAI TTS
- Content-Type: `audio/wav` for Sarvam TTS
- Custom header: `X-TTS-Engine`

### Mobile usage

Call this endpoint to read questions or reassurance prompts aloud to the patient.

### Example mobile flow

1. Backend returns audio data.
2. Mobile app plays it using an audio player.
3. After speech ends, app records the patient response.

---

## 5.4 Speech-to-text transcription

### POST /api/stt

Purpose:

- transcribes a user’s spoken response into text
- supports Indic languages through Sarvam and non-Indic languages through OpenAI Whisper

### Multipart form data

Field name: `file`

Optional field:

- `lang`: language code, e.g. `en-IN`, `hi-IN`, `ta-IN`

### Example

```bash
curl -X POST http://localhost:8787/api/stt \
  -F "lang=en-IN" \
  -F "file=@recording.webm"
```

### Response

```json
{
  "text": "I feel very low and have trouble sleeping.",
  "engine": "openai:whisper-1"
}
```

### Mobile usage

Use this endpoint after the user finishes speaking.

Typical sequence:

1. record audio on mobile
2. send audio file to `/api/stt`
3. use returned text in the chat flow

---

## 5.5 Risk detection gate

### POST /api/risk-detect

Purpose:

- checks the last two conversation turns for potential crisis/self-harm content
- decides whether the system should halt the interview and escalate

### Request body

```json
{
  "messages": [
    { "role": "user", "content": "I feel really low today." },
    { "role": "assistant", "content": "I’m here to help you talk about what is going on." }
  ]
}
```

### Response

```json
{
  "risk": "possible",
  "type": ["self_harm"],
  "evidence": "I feel really low today.",
  "transcript_quality": "clear",
  "halt": true,
  "resources": {
    "primary": "Tele-MANAS 14416",
    "note": "Displayed from application constants."
  },
  "crisis_prompt": "The patient may be at risk. Stop the interview and provide local emergency support guidance."
}
```

### Risk classification

The backend logic treats the following as halt conditions:

- `possible`
- `explicit`

If the response indicates `halt: true`, the mobile app must:

1. stop the interview flow
2. show crisis guidance
3. provide hotline/contact info
4. avoid continuing the question flow

### Mobile usage

Call this endpoint after each user message or after each collected transcript turn. This is your safety gate.

---

## 5.6 Structured extraction endpoint

### POST /api/extract

Purpose:

- turns the complete interview transcript into a structured patient history JSON object
- used to produce downstream clinical-summary data

### Request body

```json
{
  "transcript": "Patient: I have trouble sleeping. Assistant: I’m sorry. Tell me more.",
  "language": "en"
}
```

### Response

Returns a JSON object that may contain fields such as:

```json
{
  "screens": ["depression", "anxiety", "suicide"],
  "summary": {
    "chief_complaint": "low mood and sleep disturbance"
  },
  "risk_flags": ["self_harm"]
}
```

### Mobile usage

Call this after the interview is complete, or after the user has completed the intake flow.

---

## 5.7 Clinical summary endpoint

### POST /api/summary

Purpose:

- generates a clinician-friendly summary JSON object from patient history and scores

### Request body

```json
{
  "patient": {
    "age": 27,
    "sex": "female",
    "language": "English"
  },
  "history": {
    "screens": ["depression", "anxiety"]
  },
  "scores": [
    {
      "instrument": "PHQ-9",
      "domain": "Depression",
      "score": 14,
      "max": 27,
      "severity": "Moderate"
    }
  ],
  "escalation": {
    "level": "none",
    "reasons": []
  }
}
```

### Response

Returns a JSON object such as:

```json
{
  "headline": "Patient reports low mood and sleep disturbance.",
  "risk_level": "none",
  "recommendations": ["Continue supportive care follow-up"]
}
```

### Mobile usage

Use this endpoint when you want to prepare a final result card or export for triage review.

---

## 6. Recommended mobile integration flow

## Step 1: App startup

Call `GET /api/health` before showing the interview UI.

If the call fails:

- show a retry screen
- do not start intake

## Step 2: Request the first interview turn

Send a request to `/api/chat` with the current session messages.

Example:

```json
{
  "module": "mindbalance",
  "messages": [],
  "temperature": 0.3
}
```

The mobile app should display the assistant’s response text to the user.

## Step 3: Use TTS playback

If the app supports voice playback:

- send the assistant response text to `/api/tts`
- play the returned audio file

## Step 4: Record patient response

- use the phone mic to capture audio
- send the recording to `/api/stt`
- get transcribed text back

## Step 5: Run the risk gate

Before continuing the interview, send the latest user transcript or the last two messages to `/api/risk-detect`.

If `halt` is `true`:

- stop the interview
- show crisis resources
- offer immediate safety guidance

## Step 6: Continue conversation

Keep sending the latest conversation history to `/api/chat`.

## Step 7: Generate final summary

When the interview is complete:

1. call `/api/extract`
2. call `/api/summary`
3. render the final structured report in the mobile app

---

## 7. Example fetch calls

### Health check

```js
const res = await fetch('http://localhost:8787/api/health');
const data = await res.json();
```

### Chat

```js
const res = await fetch('http://localhost:8787/api/chat', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    module: 'mindbalance',
    messages: [
      { role: 'user', content: 'I feel low.' }
    ],
    temperature: 0.3
  })
});
```

### STT

```js
const fd = new FormData();
fd.append('lang', 'en-IN');
fd.append('file', audioBlob, 'audio.webm');

const res = await fetch('http://localhost:8787/api/stt', {
  method: 'POST',
  body: fd
});
```

### TTS

```js
const res = await fetch('http://localhost:8787/api/tts', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    text: 'How are you feeling today?',
    lang: 'en-IN',
    voice: 'shimmer',
    langEn: 'English',
    gender: 'female'
  })
});
```

---

## 8. Error handling guidelines

Handle these statuses explicitly:

- `400`: malformed request
- `502`: upstream provider error
- `404`: endpoint missing
- `500`: server-side issue

### Recommended mobile behavior

- show a friendly user message
- surface the backend error in debug builds only
- avoid crashing the interview flow for transient failures
- retry `GET /api/health` or restart the intake session if the proxy becomes unavailable

---

## 9. Recommended state model for mobile app

Maintain a local session object such as:

```json
{
  "sessionId": "uuid",
  "module": "mindbalance",
  "messages": [],
  "transcript": "",
  "risk": null,
  "summary": null,
  "isCrisis": false
}
```

This lets you:

- keep the interview flow consistent
- replay or export sessions
- stop on `halt: true`

---

## 10. Deployment guidance for mobile apps

For a real mobile app deployment:

- host the proxy on a secure HTTPS domain
- place it behind your own backend gateway
- enforce authentication between app and proxy
- use a reverse proxy such as Nginx or Azure App Service
- configure a proper domain and TLS certificate

Suggested production pattern:

```text
Mobile app -> HTTPS API Gateway -> Backend Proxy -> OpenAI/Sarvam
```

---

## 11. Integration checklist

Before shipping to mobile:

- [ ] proxy is hosted over HTTPS
- [ ] app has a stable base URL
- [ ] health endpoint is reachable
- [ ] STT/TTS are working on real devices
- [ ] risk detection gate is enforced before continuing the interview
- [ ] all provider keys are server-side only
- [ ] consent and retention policy exist
- [ ] emergency support UI is shown when `halt: true`

---

## 12. Quick summary

The backend API is designed for a mobile interview app to use as a safe, provider-proxied orchestration layer.

The major flow is:

1. `GET /api/health`
2. `POST /api/chat` for interview turn generation
3. `POST /api/tts` for voice playback
4. `POST /api/stt` for microphone capture
5. `POST /api/risk-detect` as the safety gate
6. `POST /api/extract`
7. `POST /api/summary`

If you want, I can next generate a ready-to-copy mobile integration spec for:

- React Native
- Flutter
- Android native Kotlin
- iOS native Swift
