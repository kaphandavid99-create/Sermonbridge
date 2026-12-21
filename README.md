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

## Local data

SQLite is stored at `.data/sermonbridge.sqlite`. It is created and migrated automatically. The database contains all 66 Bible books and the full public-domain World English Bible Protestant Edition (WEB), seeded locally from [eBible.org](https://ebible.org/engwebp/). Bible lookup and projection do not require a Bible API key.

No dashboard statistic is fake data. Counts are returned from real data or remain at zero/empty until sessions are recorded.

## Optional credentials

Copy `.env.example` to `.env.local` and add credentials later:

- `DEEPL_API_KEY`: DeepL translation (currently integrated)
- `GOOGLE_TRANSLATE_API_KEY`: Google Cloud Translation API v2
- `BIBLE_API_KEY` and `BIBLE_API_BASE_URL`: optional API.Bible connection for NIV, NKJV, and Amplified when included in your API plan
- `NEON_DATABASE_URL`: optional cloud synchronization
- `DEEPGRAM_API_KEY`: Deepgram streaming speech recognition
- `R2_ACCOUNT_ID`, `R2_BUCKET_NAME`, `R2_ACCESS_KEY_ID`, and `R2_SECRET_ACCESS_KEY`: private Cloudflare R2 storage for sermon audio and uploaded media. The token needs Object Read & Write access to the configured bucket. `R2_ENDPOINT` is optional and defaults from the account ID; `R2_REGION` defaults to `auto`.
- `AUTH_URL`, `AUTH_SECRET`, `AUTH_GOOGLE_ID`, and `AUTH_GOOGLE_SECRET`: Google OAuth for the restricted super-admin dashboard.

API.Bible requests run on the server. Licensed text is fetched when searched and is not imported into SQLite or stored in browser localStorage. Search results display the copyright notice returned by API.Bible. No credential is stored in browser code or localStorage.

On the live page, enable **Save sermon audio to Cloudflare R2** before starting a service to record audio. Recording is off by default and uploads through the app server after you stop; keep the page open until upload finishes. Recordings are stored in the private R2 bucket and can be downloaded from **History**. Uploads are limited to 250 MB and do not require an R2 CORS policy.

### Platform media and super-admin access

The `/admin` dashboard and its management APIs require a Google account with a verified email matching `kaphandavid99@gmail.com`. To configure sign-in:

1. In Google Cloud Console, create an OAuth client ID with application type **Web application**.
2. Add `http://localhost:3000` as an authorized JavaScript origin for local development.
3. Add `http://localhost:3000/api/auth/callback/google` as an authorized redirect URI. Add the equivalent HTTPS callback URI for each production domain.
4. Copy `.env.example` to `.env.local`, then set `AUTH_URL` to the app origin, `AUTH_GOOGLE_ID` and `AUTH_GOOGLE_SECRET` to the client credentials, and `AUTH_SECRET` to a new random secret. Generate one with:

   ```powershell
   node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
   ```

5. If the Google OAuth consent screen is in testing mode, add `kaphandavid99@gmail.com` as a test user. Restart the app after changing `.env.local`.

The platform's **Media Library** page is available to all users. Anyone using the platform can upload or delete JPEG, PNG, WebP, GIF, MP4, WebM, and MOV files (up to 250 MB each) and send them to the open projector output. Since this page is open to platform users, anyone who can reach the app can also manage its media and use R2 storage. Videos start muted; use the video controls on the projector to enable sound. Media files are private in R2 and are played using short-lived signed URLs. The media catalog and logo selection are stored in `.data/sermonbridge.sqlite`, so keep that directory persistent and backed up.

The super-admin dashboard shows platform service status and is the only place to upload the navigation logo. Logo changes still require the verified super-admin Google account.

The dashboard stays locked if OAuth is not configured. Never expose OAuth or R2 credentials with `NEXT_PUBLIC_` variables or share them in chat.

## Offline status

When the app is already open, prefetched dashboard pages can still be navigated while offline. Failed Next.js navigation requests wait and retry when connectivity returns; pages that need server data may show incomplete content until then. Session and transcript data can be saved to local SQLite and queued for cloud sync, and the bundled WEB text can be searched locally. Deepgram transcription and DeepL/Google translation require internet. Browser speech recognition may send audio to the browser vendor and is not guaranteed to work offline. API.Bible translations require internet. Whisper.cpp and Argos Translate are not integrated, so fully offline transcription and automatic translation are not available. This is not a service-worker PWA: reloading a remote-hosted app or reopening it after closing the tab is not guaranteed to work offline.

## Windows/Tauri

Install the Windows Rust toolchain and Microsoft C++ build tools, then:

```powershell
npm run tauri:dev
npm run tauri build
```

The desktop shell uses `http://localhost:3000` for development. A production sidecar or bundled Node/Next server is required before distributing the NSIS installer.

## Projector

The projector route has no dashboard controls, so the audience display never shows the operator dashboard. It keeps the latest valid scripture and can receive sermon text, scripture, and image/video projection updates over a browser `BroadcastChannel`.
