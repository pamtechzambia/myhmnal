# MyHymnal

Offline-first multilingual church hymnal and presentation system for Tonga–English and Bemba–English worship services.

## Complete library

The official release includes:

- **Tonga–English:** 311 main hymns and 30 choruses — 341 songs.
- **Bemba–English:** 311 main hymns and 8 song-service choruses — 319 songs.
- **Total:** 660 songs and more than 3,500 presentation slides.

The text is imported from the supplied hymn PowerPoint collections. Where the source contains only the primary language, the application preserves it rather than inventing an English translation.

## Main application features

- Search by hymn number, local-language title or English title.
- Direct hymn-number navigation.
- Separate main-hymn and chorus sections.
- Large 16:9 presentation stage.
- Tonga/Bemba lyrics in white and English lyrics in yellow.
- Presenter current/next previews.
- Separate audience/projector window synchronized with `BroadcastChannel` and a local-storage fallback.
- Verse/refrain buttons, keyboard navigation and fullscreen.
- Black screen, white screen, font scaling and English visibility controls.
- Persistent service presentation queue.
- Offline-first IndexedDB library and service-worker cache.
- Automatic safe official-library upgrades that add missing songs while protecting local edits.
- Complete local editor for metadata, verses, refrains, ordering, duplication, archiving and deletion.
- Import/export backup and official-restore controls.
- Public suggestion workflow and owner-only release administration.

## Routes

- `/` — main hymnal and presenter controls.
- `/presenter.html` — audience/projector view.
- `/owner.html` — owner release-management portal.
- `/suggest.html` — correction and addition suggestions.

## Development

```bash
npm install
npm run dev
```

## Production build

```bash
npm install
npm run build
```

Vite builds the multi-page application to `dist/`. The canonical runtime library is `public/data/official.json`.

## Vercel deployment

- Framework preset: **Vite**
- Root directory: repository root
- Build command: `npm run build`
- Output directory: `dist`

Owner publishing requires these Vercel environment variables:

```text
ADMIN_SECRET=<private owner publishing password>
GITHUB_TOKEN=<fine-grained token with Contents read/write for pamtechz/myhymal>
GITHUB_REPOSITORY=pamtechz/myhymal
GITHUB_BRANCH=main
```

The GitHub token is used only by the serverless publishing function and must never be included in browser JavaScript or committed files.
