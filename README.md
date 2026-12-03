# Prova

Prep for musicians: auditions, competitions, concerts and recitals, juries and exams, school band / orchestra / choir events, and anything else a person names themselves.

React 19 + Vite + Tailwind, with Supabase for sign-in and data, deployed on Vercel. `api/notify.js` is a daily cron that sends web-push reminders; `api/studio.js` serves the teacher / parent view and profile photos.

## How it is put together

**The core is generic.** Everything is an *event* (the thing being prepared for, with a date) holding *items* (the material to prepare), grouped into *preps*. The core (`src/core/`) never mentions auditions or excerpts.

- `src/core/model.js`: events, items, preps, readiness, milestones.
- `src/core/templates.js`: the template registry and everything read through a template (labels, statuses, starter lists).
- `src/core/store.js`: the only file that knows how the model is stored. The Supabase tables keep their original names (`auditions`, `excerpts`, `orchestra`...), and this adapter maps to and from them, so nothing needed migrating.

**A prep type is a template.** Each file in `src/templates/` is one prep type: its words, the sections of the app and what they are called, the kinds of event it offers (each with fields, statuses, a starter list of items, a checklist, suggested milestones and reflection prompts) and the coach's tone. Templates are picked up automatically:

> To add a new audience, add one file to `src/templates/` that default-exports a template. Nothing in the core changes.

On first launch a person picks a prep type and the app lays itself out from that template. They can add, switch, rename and delete preps at any time. The app's accent colour follows the open prep.

**People can edit templates.** Settings → Event templates lets anyone change a kind's starter list, checklist and milestones, or save a copy under their own name (requirements differ by state and by year). Those edits are stored in settings (`kindOverrides`, `customKinds`, `milestoneTemplates`).

## Sharing with a teacher or parent

A student adds a teacher or parent under Sharing, by the teacher's code or email, or by accepting an invitation, and agrees to exactly what will be seen: events and dates, items and readiness, checklists, milestones and practice minutes. Never notes, reflections or messages. They can stop at any time.

The grant lives in the student's own settings (`sharing`). `api/studio.js` checks the caller's session, returns only students whose `sharing` names the caller, and strips everything outside the agreed list. It needs `SUPABASE_SERVICE_ROLE_KEY` (already used by the reminder job).

A teacher's settings hold `studio: {relation, invites, plan: {payer: "owner", seats}, orgId}`. `plan` and `orgId` are placeholders: the intent is that one teacher (or a parent, or a school director) pays for their group and students never pay, with `orgId` leaving room for a school-level account. **No billing is implemented.**

## Under-18s

Sign-up asks people to confirm they are 18 or older and is closed otherwise. `VITE_ALLOW_UNDER_18_SIGNUP=true` opens it; leave it unset until parental consent and privacy handling for minors are in place (`src/config.js`). The confirmation is self-declared.

## Profile photos

People can upload a photo or pick a composer avatar. Photos are resized in the browser and stored in a public `avatars` storage bucket by `api/studio.js` (created on first use). If that route is unavailable, a small copy is kept with the profile instead.

## Develop

```
npm install
npm run dev
```

Needs `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` and, for notifications, `VITE_VAPID_PUBLIC_KEY`. The `/api` routes run on Vercel, not under `npm run dev`.
