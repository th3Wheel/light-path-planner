# Light path planner

Plan light-strand runs on a house from photos: trace rooflines and windows, set a scale, and get the
shortest wiring order, power feed points, supply sizing and WLED 16.0.1 segment JSON.

The app is a single self-contained page published as a claude.ai page. The source is strict TypeScript in
`src/`; `pnpm build` bundles it with the page template (`index.html`) into one file, `dist/index.html`.

```bash
pnpm install --frozen-lockfile
pnpm check
```

- Project workflow guide: [docs/agent-engineering.md](docs/agent-engineering.md)
- Decisions: [docs/decisions/](docs/decisions/)
- Glossary: [docs/glossary.md](docs/glossary.md)
