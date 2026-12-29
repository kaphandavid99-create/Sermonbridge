# Sermon Bridge

Sermon Bridge is a bilingual English/French church presentation system built with Next.js, TypeScript, SQLite, and a Tauri Windows desktop shell.

## Run locally

```powershell
npm install
npm run dev
```

Open `http://localhost:3000`. The operator interface is at `/live`; the fullscreen presentation route is `/projector`.

## First setup

1. Use a Chromium-based browser or the Tauri WebView.
2. Allow microphone access.
3. Select the church sound mixer or microphone in **Audio & AI**.
4. Connect the HDMI display and set Windows display mode to **Extend** (not Duplicate). The Tauri desktop app automatically opens the projector-only view fullscreen on the second display. In a Chromium browser, click **Projector output** in the header or **Send to projector display** on the live page once to grant display access, then click again to open the output window. In the popup, click **Enter fullscreen** to hide browser controls and fill the screen; press **Esc** to exit. If you connect HDMI afterward, open the output window before connecting so it can move to the new display.
5. Use **Bible Library** to search English or French references.
6. In **Settings**, select a default Bible version, choose the projector design, a bundled display font (serif, sans-serif, or decorative script), its weight and size, and enable **Automatically project confirmed references**. Save settings to apply the presentation choices. During a live sermon, saying a reference with **NIV**, **NKJV**, or **Amplified** selects and projects that version; otherwise Sermon Bridge uses the saved default. The projector shows the translation and its copyright notice.
   For song lyrics, open **Songs**, select a song, enable **Auto-advance from microphone**, and choose **Project current lyrics**. Start listening on **Live** with a microphone that clearly hears the choir; recognized lyric words or phrases can then jump the projector to a matching slide in the selected song, including a slide earlier in the song. For lyrics outside English and French, select **Deepgram multilingual live transcription** in Settings and leave the Live source language on **Auto-detect supported language**. Available languages depend on the transcription model.
7. To add another Bible translation, import a JSON file in **Bible Library**. The importer accepts this structure; book numbers follow standard Bible order from Genesis (1) through Revelation (66):

```json
{
  "translation": {
    "name": "Example Translation",
    "language": "en",
    "abbreviation": "EXM",
    "copyright_notice": "Copyright notice from the publisher",
    "license_information": "License terms permitting local use"
  },
  "verses": [
    { "book_number": 43, "chapter": 3, "verse": 16, "content": "Licensed verse text" }
  ]
}
```

Confirm that your license permits local storage and use before importing. Importing the same abbreviation again updates that translation's verse content.

## Data storage

For local and desktop use, SQLite is stored at `.data/sermonbridge.sqlite` and is created and migrated automatically. The database contains all 66 Bible books and the full public-domain World English Bible Protestant Edition (WEB), seeded locally from [eBible.org](https://ebible.org/engwebp/). Bible lookup and projection do not require a Bible API key.

On Vercel, SQLite is temporary and is used only for the bundled Bible reference data. Neon stores sermon sessions, transcripts, detected scriptures, media metadata, and imported Bible translations; Cloudflare R2 stores uploaded media and sermon recordings. Set `NEON_DATABASE_URL` in the Vercel project before deploying. If Neon is missing or unreachable, data-writing and status endpoints report an error rather than saving data to a disposable function instance.

No dashboard statistic is fake data. Counts are returned from real data or remain at zero/empty until sessions are recorded.

## Optional credentials

Copy `.env.example` to `.env.local` and add credentials later:

- `DEEPL_API_KEY`: DeepL translation (currently integrated)
- `GOOGLE_TRANSLATE_API_KEY`: Google Cloud Translation API v2
- `BIBLE_API_KEY` and `BIBLE_API_BASE_URL`: optional API.Bible connection for NIV, NKJV, and Amplified when included in your API plan
- `NEON_DATABASE_URL`: Neon Postgres connection string; required for persistent data on Vercel and optional for local cloud synchronization
- `DEEPGRAM_API_KEY`: Deepgram streaming speech recognition
- `R2_ACCOUNT_ID`, `R2_BUCKET_NAME`, `R2_ACCESS_KEY_ID`, and `R2_SECRET_ACCESS_KEY`: private Cloudflare R2 storage for sermon audio and uploaded media. The token needs Object Read & Write access to the configured bucket. `R2_ENDPOINT` is optional and defaults from the account ID; `R2_REGION` defaults to `auto`.

API.Bible requests run on the server. Licensed text is fetched when searched and is not imported into SQLite or stored in browser localStorage. Search results display the copyright notice returned by API.Bible. No credential is stored in browser code or localStorage.

On the live page, enable **Save sermon audio to Cloudflare R2** before starting a service to record audio. Recording is off by default and uploads through the app server after you stop; keep the page open until upload finishes. Recordings are stored in the private R2 bucket and can be downloaded from **History**. Vercel limits request bodies sent through app functions, so large sermon recordings may be rejected; the direct-to-R2 upload flow described below currently applies to the Media Library.

### Platform media and administration

The platform's **Media Library** page is available to all users. Anyone using the platform can upload or delete JPEG, PNG, WebP, GIF, MP4, WebM, and MOV files (up to 250 MB each) and send them to the open projector output. Files larger than 4 MB upload directly from the browser to R2 with a short-lived signed URL to avoid Vercel's function request-body limit; configure the bucket's CORS policy to allow `PUT` from your deployed app origin (and local development origin if needed), with the `Content-Type` request header. For example, add this in the R2 bucket CORS settings, replacing the Vercel origin with the actual app domain:

```json
[
  {
    "AllowedOrigins": ["https://your-app.vercel.app", "http://localhost:3000"],
    "AllowedMethods": ["PUT"],
    "AllowedHeaders": ["Content-Type"],
    "MaxAgeSeconds": 3600
  }
]
```

Smaller uploads go through the app server. Since this page is open to platform users, anyone who can reach the app can also manage its media and use R2 storage. Videos start muted; use the video controls on the projector to enable sound. Media files are private in R2 and are played using short-lived signed URLs. Media catalog records are stored in Neon on Vercel and in SQLite for local/desktop use.

The super-admin dashboard and its management API endpoints are disabled. There is no Google sign-in or in-app admin logo management. Never expose R2 credentials with `NEXT_PUBLIC_` variables or share them in chat.

## Offline status

When the local or desktop app is already open, prefetched dashboard pages can still be navigated while offline. Failed Next.js navigation requests wait and retry when connectivity returns; pages that need server data may show incomplete content until then. Local sessions and transcripts can be saved to SQLite and queued for cloud sync, and the bundled WEB text can be searched locally. On Vercel, persistent session data requires Neon and cannot be saved offline. Deepgram transcription and DeepL/Google translation require internet. Browser speech recognition may send audio to the browser vendor and is not guaranteed to work offline. API.Bible translations require internet. Whisper.cpp and Argos Translate are not integrated, so fully offline transcription and automatic translation are not available. This is not a service-worker PWA: reloading a remote-hosted app or reopening it after closing the tab is not guaranteed to work offline.

## Windows/Tauri

Install the Windows Rust toolchain and Microsoft C++ build tools, then:

```powershell
npm run tauri:dev
npm run tauri build
```

The desktop shell uses `http://localhost:3000` for development. A production sidecar or bundled Node/Next server is required before distributing the NSIS installer.

## Projector

The projector route has no dashboard controls, so the audience display never shows the operator dashboard. It keeps the latest valid scripture and can receive sermon text, scripture, and image/video projection updates over a browser `BroadcastChannel`.

## QR phone remote control

Phone pairing is available only on the online deployment. Open the deployed Sermon Bridge URL on the PC, choose **Connect Phone**, scan its QR code with the phone, then approve the phone on the PC. Once connected, tap the **Live** shortcut on the phone, then tap **Start** and allow microphone access when prompted. The phone captures and translates the sermon, then sends the live projection to the connected PC. Keep the PC projector output open. Local development intentionally hides phone controls and does not reconnect saved local phone sessions.

### Vercel setup

Vercel does not run the persistent Socket.IO custom server. The app automatically selects hosted pairing when built by Vercel. Create an [Ably](https://ably.com/) app and configure the existing [Neon](https://neon.tech/) database, then set these environment variables in the Vercel project:

- `ABLY_API_KEY` — a server-side Ably API key with publish and token-creation permissions
- `NEON_DATABASE_URL` — the PostgreSQL connection string for the existing Neon project

Set the variables for each Vercel environment you will use (Preview and Production, as appropriate), then redeploy. For other hosted environments, set `NEXT_PUBLIC_REMOTE_PROVIDER=ably` explicitly. Neon stores expiring pairing sessions, device credentials, state, and rate limits; Ably relays commands and WebRTC signaling. Do not expose the Ably key or Neon connection string through `NEXT_PUBLIC_` variables.

Hosted pairing tokens are single-use and expire after five minutes; an unused session expires after ten minutes, while an active session expires after twelve hours. After the first phone is paired, use **Create a code for another phone** to issue another one-use QR code. Vercel deployments use HTTPS, which is required by mobile browsers for camera and microphone access.

WebRTC microphone transport may need a TURN relay on restrictive networks. Configure `TURN_URL`, `TURN_USERNAME`, and `TURN_CREDENTIAL` as server-only Vercel environment variables; the app returns them only to authenticated paired clients. TURN is optional, but STUN alone cannot guarantee connectivity through every firewall. The microphone is transported to the PC browser; it is not connected to speech transcription.

For LAN use with the local Socket.IO server, open port 3000 on the PC and connect the phone to `http://<pc-lan-ip>:3000`. To use the phone camera over a local network, browsers may require HTTPS or a trusted local-development setup.
