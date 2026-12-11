# ابدأ الوقاية · Start Preventing

An Arabic (RTL) web app that turns a short health profile (age, sex, height, weight, pregnancy, smoking, risk factors) into a personalised list of preventive screenings and services.

Recommendations come from two sources only: Saudi Ministry of Health guidance and USPSTF Grade A recommendations. The dataset is in [`public/recommendations.json`](public/recommendations.json); the full spec is in [`PROJECT_PROMPT.md`](PROJECT_PROMPT.md).

Live: https://start-preventing-dymn.vercel.app

> This is an educational tool, not medical advice. Talk to a clinician before acting on any recommendation.

## Run locally

```sh
npm install
npm run dev
```

The screening page works without any configuration. The contact form, analytics and `/dashboard-stats` need the server variables in [`.env.example`](.env.example) (Telegram bot, Turso database, admin password). Create the tables with `turso db shell <name> < db/schema.sql`.

## Checks

```sh
npm test && npm run typecheck && npm run lint && npm run build
```

## License

[MIT](LICENSE)
