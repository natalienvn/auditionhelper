import webpush from "web-push";
import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const vapidPublic = process.env.VITE_VAPID_PUBLIC_KEY || process.env.VAPID_PUBLIC_KEY;
const vapidPrivate = process.env.VAPID_PRIVATE_KEY;

webpush.setVapidDetails("mailto:notifications@auditionhelper.app", vapidPublic, vapidPrivate);

function localDateStr(d) {
  if (!d) d = new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

function daysUntil(dateStr) {
  if (!dateStr) return 999;
  var today = new Date();
  today.setHours(0, 0, 0, 0);
  var target = new Date(dateStr + "T12:00:00");
  return Math.ceil((target - today) / 86400000);
}

// Each event's entry in settings.performanceMeta carries the word for that
// kind of event ("audition", "recital", "festival"...) and its dated
// deadlines, written there by the app from the event's template. Entries
// saved before that used these.
var LEGACY_NOUNS = { orchestral: "audition", school: "audition", dma: "audition", jury: "jury", competition: "competition", recital: "recital" };
var LEGACY_DEADLINES = {
  resumeDue: "Résumé / application due",
  applicationDue: "Application due",
  prescreenDue: "Pre-screening due",
  recordingDue: "Recording due",
  repSheetDue: "Rep sheet due",
  hearingDate: "Recital hearing",
  programNotesDue: "Program notes due",
};

function eventNoun(meta) {
  if (meta.noun) return meta.noun;
  if (meta.type === "other") return (meta.customLabel || "performance").toLowerCase();
  return LEGACY_NOUNS[meta.type] || "audition";
}

function eventDeadlines(meta) {
  if (meta.deadlines) return meta.deadlines;
  var details = meta.details || {};
  return Object.keys(LEGACY_DEADLINES).filter(function (k) { return details[k]; }).map(function (k) { return { label: LEGACY_DEADLINES[k], date: details[k] }; });
}

export default async function handler(req, res) {
  // Verify cron secret or allow manual trigger
  var authHeader = req.headers["authorization"];
  var cronSecret = process.env.CRON_SECRET;
  if (cronSecret && authHeader !== "Bearer " + cronSecret) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  if (!supabaseServiceKey) {
    return res.status(500).json({ error: "Missing SUPABASE_SERVICE_ROLE_KEY" });
  }
  if (!vapidPrivate) {
    return res.status(500).json({ error: "Missing VAPID_PRIVATE_KEY" });
  }

  var supabase = createClient(supabaseUrl, supabaseServiceKey);

  // Get all push subscriptions
  var { data: subs, error: subErr } = await supabase.from("push_subscriptions").select("*");
  if (subErr || !subs || subs.length === 0) {
    return res.status(200).json({ message: "No subscriptions", error: subErr });
  }

  // Group subscriptions by user
  var userSubs = {};
  subs.forEach(function (s) {
    if (!userSubs[s.user_id]) userSubs[s.user_id] = [];
    userSubs[s.user_id].push(s);
  });

  var userIds = Object.keys(userSubs);
  var sent = 0;
  var failed = 0;

  for (var u = 0; u < userIds.length; u++) {
    var userId = userIds[u];

    // Get user's auditions
    var { data: auditions } = await supabase.from("auditions").select("*").eq("user_id", userId);
    if (!auditions) continue;

    // Get user's settings for milestones
    var { data: settingsRow } = await supabase.from("user_settings").select("settings").eq("user_id", userId).maybeSingle();
    var settings = (settingsRow && settingsRow.settings) || {};
    var meta = settings.performanceMeta || {};
    var milestonesList = settings.milestonesList || [];
    var byId = {};

    var notifications = [];

    // Reminders for upcoming performances, worded for the kind of performance
    auditions.forEach(function (a) {
      byId[a.id] = a;
      if (a.status !== "Preparing") return;
      var m = meta[a.id] || {};
      var noun = eventNoun(m);
      var shortName = a.short_name || a.orchestra;

      if (a.date) {
        var days = daysUntil(a.date);
        if (days === 7) {
          notifications.push({ title: "📅 1 week until your " + noun, body: shortName + " is in 7 days!", tag: "aud-7-" + a.id });
        } else if (days === 3) {
          notifications.push({ title: "📅 3 days until your " + noun, body: shortName + " is in 3 days!", tag: "aud-3-" + a.id });
        } else if (days === 1) {
          notifications.push({ title: "📅 Your " + noun + " is tomorrow!", body: shortName + " is tomorrow. You've got this! 💪", tag: "aud-1-" + a.id });
        } else if (days === 0) {
          notifications.push({ title: "🎵 It's " + noun + " day!", body: "Today is " + shortName + ". Break a leg! 🎶", tag: "aud-0-" + a.id });
        }
      }

      // Deadlines for this event (application due, recording due, hearing...)
      eventDeadlines(m).forEach(function (dl, i) {
        var dd = daysUntil(dl.date);
        if (dd === 7 || dd === 1 || dd === 0) {
          notifications.push({
            title: "🗓️ " + dl.label + (dd === 0 ? " today" : dd === 1 ? " tomorrow" : " in 7 days"),
            body: shortName,
            tag: "dl-" + i + "-" + dd + "-" + a.id,
          });
        }
      });
    });

    // Milestones from the Milestones tab: due today, or overdue by a day
    milestonesList.forEach(function (ml) {
      if (ml.completed || !ml.date) return;
      var mlDays = daysUntil(ml.date);
      if (mlDays !== 0 && mlDays !== -1) return;
      var names = (ml.auditionIds || [])
        .map(function (id) { return byId[id] ? byId[id].short_name || byId[id].orchestra : ""; })
        .filter(Boolean)
        .join(", ");
      notifications.push({
        title: mlDays === 0 ? "🎯 Milestone today" : "⚠️ Milestone overdue",
        body: (names ? names + ": " : "") + ml.label + (mlDays === -1 ? " (was due yesterday)" : ""),
        tag: (mlDays === 0 ? "ml-" : "ml-overdue-") + ml.id,
      });
    });

    // Send notifications to all of this user's subscriptions
    for (var n = 0; n < notifications.length; n++) {
      var payload = JSON.stringify(notifications[n]);
      var userSubList = userSubs[userId];
      for (var s = 0; s < userSubList.length; s++) {
        var sub = userSubList[s];
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth },
            },
            payload
          );
          sent++;
        } catch (err) {
          failed++;
          // Remove invalid subscriptions (expired, unsubscribed)
          if (err.statusCode === 404 || err.statusCode === 410) {
            await supabase.from("push_subscriptions").delete().eq("id", sub.id);
          }
        }
      }
    }
  }

  return res.status(200).json({ sent: sent, failed: failed });
}
