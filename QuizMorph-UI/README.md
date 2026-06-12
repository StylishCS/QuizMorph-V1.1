# QuizMorph-UI

React + Vite + Tailwind SPA for QuizMorph. Talks to **QuizMorph-core**.

## Setup

```bash
cp .env.example .env       # set VITE_API_URL (default http://localhost:3001)
npm install
npm run dev                # http://localhost:5173
```

## Pages

- **/login** — Continue with Google (redirects to the API's OAuth flow).
- **/auth/callback** — receives the JWT from the API and stores it.
- **/** — dashboard: list of scans, status, "New scan".
- **/upload** — drag-and-drop upload, optional page-range, progress.
- **/documents/:id** — review & **edit** extracted questions/answers/passages,
  view figures inline, then **Generate Google Form** (with optional timer).
  "Developer details" shows the raw extraction JSON.

## Notes

- Auth token is a JWT issued by the API, kept in `localStorage`; the axios
  client attaches it as a bearer and redirects to `/login` on 401.
- Figure images are fetched as authenticated blobs (the asset endpoint requires
  the bearer token), see `src/components/AssetImage.tsx`.
- While a document is `PROCESSING`, the dashboard and detail page poll for
  status and show a progress bar.
