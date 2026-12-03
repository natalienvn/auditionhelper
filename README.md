# Prova

Performance prep for musicians: orchestral auditions, school and college auditions, juries, competitions, recitals, and any other performance you name yourself.

React 19 + Vite + Tailwind, with Supabase for sign-in and data, deployed on Vercel. `api/notify.js` is a daily cron that sends web-push reminders.

## How performance types work

`src/performanceTypes.js` defines each type: its wording, rounds, outcomes, extra details, starter prep checklist, suggested milestones, reflection prompts and coaching focus. Add or change a type there.

The Supabase `auditions` table predates types, so each performance's type, custom label, outcome, details and checklist are stored in `user_settings.settings.performanceMeta[id]`. The table's `status` column only holds the original four values (Preparing, Auditioned, Won, Withdrew); richer outcomes map onto those.

## Develop

```
npm install
npm run dev
```

Needs `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` and, for notifications, `VITE_VAPID_PUBLIC_KEY`.
