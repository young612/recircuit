# ReCircuit

Point your camera at any old electronic device. Gemini identifies it and every part inside, a 3D exploded model shows what to **reuse** (green), **recycle** (orange) or handle as **hazardous** (yellow), and a map shows real drop-off locations around Oakville. Built for Hack the Ridge 2026.

## Run it

```bash
npm install
cp .env.example .env.local   # then paste your Gemini key after GEMINI_API_KEY=
npm run dev                  # http://localhost:5173
```

- The Gemini key is read by the dev server only (`server/teardown.ts`) and never sent to the browser. Never commit `.env.local`.
- Cameras only work on `localhost` or HTTPS. To scan with a phone on the same Wi-Fi: `npm run dev:phone` and open the `https://` Network address.
- Hand tracking (MediaPipe, on-device) runs from the mini camera docked in the corner of the Scan page.

## Where things are

| Path | What |
|---|---|
| `src/pages/Landing.tsx` | Home page: scroll-driven 3D teardown, live circuit background |
| `src/pages/Scan.tsx` | Camera / photo → Gemini → 3D parts model |
| `src/components/PartsModel3D.tsx`, `parts3d.ts` | Realistic exploded 3D parts built from Gemini's part list |
| `src/pages/Guide.tsx`, `src/guide.ts` | "Take it apart": safe step-by-step disassembly guide; the 3D model lifts out each step's parts |
| `server/teardown.ts` | `/api/teardown` and `/api/guide`: Gemini with JSON schemas, safety rules (refuses CRTs, microwaves, swollen batteries), falls back to other models when busy |
| `src/pages/Place.tsx`, `src/data.ts` | Drop-off map with sourced locations (Recycle My Electronics, Halton Region) |
| `src/hands/` | MediaPipe hand tracking: pinch to capture, pinch to rotate / zoom the model |
