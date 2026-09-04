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
    var milestoneComplete = settings.milestoneComplete || {};
    var defaultMilestones = [
      { daysOut: 21, label: "Play excerpts for a friend/colleague" },
      { daysOut: 14, label: "Full run-through for someone" },
      { daysOut: 7, label: "Mock audition (simulate real conditions)" },
      { daysOut: 3, label: "Final dress run-through" },
    ];
    var milestones = settings.runThroughMilestones || defaultMilestones;

    var notifications = [];

    // Check for auditions coming up soon
    auditions.forEach(function (a) {
      if (a.status !== "Preparing") return;
      if (!a.date) return;
      var days = daysUntil(a.date);

      // Audition reminders: 7 days, 3 days, 1 day, day-of
      var shortName = a.short_name || a.orchestra;
      if (days === 7) {
        notifications.push({
          title: "📅 1 week until audition",
          body: shortName + " audition is in 7 days!",
          tag: "aud-7-" + a.id,
        });
      } else if (days === 3) {
        notifications.push({
          title: "📅 3 days until audition",
          body: shortName + " audition is in 3 days!",
          tag: "aud-3-" + a.id,
        });
      } else if (days === 1) {
        notifications.push({
          title: "📅 Audition tomorrow!",
          body: shortName + " audition is tomorrow. You've got this! 💪",
          tag: "aud-1-" + a.id,
        });
      } else if (days === 0) {
        notifications.push({
          title: "🎵 Audition day!",
          body: "Today is your " + shortName + " audition. Break a leg! 🎶",
          tag: "aud-0-" + a.id,
        });
      }

      // Check milestones due today or overdue by 1 day
      milestones.forEach(function (m) {
        var mKey = a.id + "::" + m.label;
        if (milestoneComplete[mKey]) return;
        var targetDate = new Date(a.date + "T12:00:00");
        targetDate.setDate(targetDate.getDate() - m.daysOut);
        var mlDays = daysUntil(localDateStr(targetDate));
        if (mlDays === 0) {
          notifications.push({
            title: "🎯 Milestone today",
            body: shortName + ": " + m.label,
            tag: "ml-" + mKey,
          });
        } else if (mlDays === -1) {
          notifications.push({
            title: "⚠️ Milestone overdue",
            body: shortName + ": " + m.label + " (was due yesterday)",
            tag: "ml-overdue-" + mKey,
          });
        }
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
