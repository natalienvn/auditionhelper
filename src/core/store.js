// Storage adapter.
//
// The app works with a generic model: events, each holding items, plus a
// practice log, readiness levels and settings. This file is the only place
// that knows how that model is laid out in Supabase, where the tables and
// columns keep the names they were given when Prova only tracked orchestral
// auditions. Keeping the stored shape unchanged means older builds of the app
// can still read everything written here.

import { supabase } from "../supabaseClient";

function dateOnly(raw) {
  raw = raw || "";
  if (raw.length > 10) {
    var dt = new Date(raw);
    raw = dt.getFullYear() + "-" + String(dt.getMonth() + 1).padStart(2, "0") + "-" + String(dt.getDate()).padStart(2, "0");
  }
  return raw;
}

// ── Phases ─────────────────────────────────────────────
// The events table's status column only ever held four values.
var COLUMN_OF_PHASE = { active: "Preparing", done: "Auditioned", success: "Won", withdrawn: "Withdrew" };
var PHASE_OF_COLUMN = { Preparing: "active", Auditioned: "done", Won: "success", Withdrew: "withdrawn" };
// Rows saved before events had kinds were all of this kind.
var LEGACY_KIND = "orchestral";
var KIND_RENAMES = { dma: "school" };

// ── Settings ───────────────────────────────────────────
// A few settings keys are stored under their original names.
export function settingsFromStore(s) {
  if (!s) return null;
  var out = { ...s };
  if (out.excerptTimerMins !== undefined) { out.itemTimerMins = out.excerptTimerMins; delete out.excerptTimerMins; }
  var meta = {};
  Object.keys(s.performanceMeta || {}).forEach(function (id) {
    var m = s.performanceMeta[id] || {};
    var entry = { ...m, kind: KIND_RENAMES[m.type] || m.type || LEGACY_KIND };
    delete entry.type;
    meta[id] = entry;
  });
  out.eventMeta = meta;
  delete out.performanceMeta;
  out.milestonesList = (s.milestonesList || []).map(function (m) {
    var e = { ...m, eventIds: m.auditionIds || [] };
    delete e.auditionIds;
    return e;
  });
  return out;
}

export function settingsToStore(s) {
  var out = { ...s };
  if (out.itemTimerMins !== undefined) { out.excerptTimerMins = out.itemTimerMins; delete out.itemTimerMins; }
  var meta = {};
  Object.keys(s.eventMeta || {}).forEach(function (id) {
    var m = s.eventMeta[id] || {};
    var entry = { ...m, type: m.kind };
    delete entry.kind;
    meta[id] = entry;
  });
  out.performanceMeta = meta;
  delete out.eventMeta;
  out.milestonesList = (s.milestonesList || []).map(function (m) {
    var e = { ...m, auditionIds: m.eventIds || [] };
    delete e.eventIds;
    return e;
  });
  return out;
}

export async function fetchSettings() {
  var { data, error } = await supabase.from("user_settings").select("settings").maybeSingle();
  if (error) throw error;
  return data ? settingsFromStore(data.settings) : null;
}

export async function upsertSettings(userId, settings) {
  var { error } = await supabase.from("user_settings").upsert({ user_id: userId, settings: settingsToStore(settings) });
  if (error) throw error;
}

// ── Events ─────────────────────────────────────────────
// Each row comes back with the phase its status column records; the app
// combines that with the event's entry in settings.eventMeta.
export async function fetchEvents() {
  var { data, error } = await supabase.from("auditions").select("*").order("created_at", { ascending: true });
  if (error) throw error;
  return (data || []).map(eventFromRow);
}

export function eventFromRow(row) {
  return {
    id: row.id,
    title: row.orchestra || "",
    shortName: row.short_name || "",
    date: dateOnly(row.date),
    location: row.location || "",
    storedPhase: PHASE_OF_COLUMN[row.status] || "active",
    storedStatus: row.status || "",
    stage: row.round || "",
    notes: row.notes || "",
    items: row.excerpts || [],
  };
}

export function legacyKind() { return LEGACY_KIND; }

export async function upsertEvent(userId, ev, phase) {
  var { error } = await supabase.from("auditions").upsert({
    id: ev.id,
    user_id: userId,
    orchestra: ev.title,
    short_name: ev.shortName || "",
    date: ev.date || null,
    location: ev.location || "",
    status: COLUMN_OF_PHASE[phase] || "Preparing",
    round: ev.stage || "",
    notes: ev.notes || "",
    excerpts: ev.items || [],
  });
  if (error) throw error;
}

export async function deleteEventDB(id) {
  var { error } = await supabase.from("auditions").delete().eq("id", id);
  if (error) throw error;
}

// ── Practice log ───────────────────────────────────────
export async function fetchPracticeLog() {
  var { data, error } = await supabase.from("practice_log").select("*").order("created_at", { ascending: false });
  if (error) throw error;
  return (data || []).map(practiceFromRow);
}

export function practiceFromRow(row) {
    return {
      id: row.id,
      itemId: row.excerpt_id || "",
      eventId: row.audition_id || "",
      label: row.label || "",
      title: row.orchestra || "",
      short: row.short_name || "",
      minutes: row.minutes || 0,
      note: row.note || "",
      date: dateOnly(row.date),
    };
}

export async function insertPractice(userId, p) {
  var { error } = await supabase.from("practice_log").insert({
    id: p.id,
    user_id: userId,
    excerpt_id: p.itemId,
    audition_id: p.eventId,
    label: p.label,
    orchestra: p.title,
    short_name: p.short || "",
    minutes: p.minutes,
    note: p.note || "",
    date: p.date,
  });
  if (error) throw error;
}

export async function deletePracticeDB(id) {
  var { error } = await supabase.from("practice_log").delete().eq("id", id);
  if (error) throw error;
}

export async function updatePracticeDB(id, fields) {
  var updateObj = {};
  if (fields.minutes !== undefined) updateObj.minutes = fields.minutes;
  if (fields.note !== undefined) updateObj.note = fields.note;
  var { error } = await supabase.from("practice_log").update(updateObj).eq("id", id);
  if (error) throw error;
}

// ── Readiness (per item, keyed by the item's normalised name) ──
export async function fetchReadiness() {
  var { data, error } = await supabase.from("readiness").select("*");
  if (error) throw error;
  var map = {};
  (data || []).forEach(function (row) { map[row.excerpt_key] = row.level; });
  return map;
}

export async function upsertReadiness(userId, key, level) {
  var { error } = await supabase.from("readiness").upsert(
    { user_id: userId, excerpt_key: key, level: level },
    { onConflict: "user_id,excerpt_key" }
  );
  if (error) throw error;
}

// ── Activity feed names ────────────────────────────────
var STORED_ACTIVITY = { event_added: "audition_added", event_status: "audition_status" };
var APP_ACTIVITY = { audition_added: "event_added", audition_status: "event_status" };

function activityToStore(data) {
  var d = { ...(data || {}) };
  if (d.title !== undefined) { d.orchestra = d.title; delete d.title; }
  return d;
}
function activityFromStore(row) {
  var d = { ...(row.event_data || {}) };
  if (d.orchestra !== undefined) { d.title = d.orchestra; delete d.orchestra; }
  return { ...row, event_type: APP_ACTIVITY[row.event_type] || row.event_type, event_data: d };
}

// ── Server routes (/api) ───────────────────────────────
// Things one person may see of another's data (a teacher's view of a
// student, for example) go through server routes that check consent.
export async function callApi(path, body) {
  var { data } = await supabase.auth.getSession();
  var token = data && data.session ? data.session.access_token : "";
  var resp = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
    body: JSON.stringify(body || {}),
  });
  var json = null;
  try { json = await resp.json(); } catch { json = null; }
  if (!resp.ok || !json) {
    var err = new Error((json && json.error) || "This isn't available right now.");
    err.status = resp.status;
    throw err;
  }
  return json;
}
// ══════════════════════════════════════════════════════
// ── FRIENDS FEATURE ──────────────────────────────────
// ══════════════════════════════════════════════════════

// ── Profile (public-facing info) ─────────────────────

export async function fetchMyProfile() {
  var { data, error } = await supabase
    .from("profiles")
    .select("id, email, display_name, avatar_id, instrument, invite_code")
    .eq("id", (await supabase.auth.getUser()).data.user.id)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function updateMyProfile(userId, fields) {
  var updateObj = {};
  if (fields.display_name !== undefined) updateObj.display_name = fields.display_name;
  if (fields.avatar_id !== undefined) updateObj.avatar_id = fields.avatar_id;
  if (fields.instrument !== undefined) updateObj.instrument = fields.instrument;
  var { error } = await supabase.from("profiles").update(updateObj).eq("id", userId);
  if (error) throw error;
}

export async function fetchProfileById(userId) {
  var { data, error } = await supabase
    .from("profiles")
    .select("id, email, display_name, avatar_id, instrument, invite_code")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

// ── Search for users (by email or invite code) ───────

export async function searchUserByEmail(email) {
  var { data, error } = await supabase
    .from("profiles")
    .select("id, email, display_name, avatar_id, instrument")
    .ilike("email", email.trim())
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function searchUserByInviteCode(code) {
  var { data, error } = await supabase
    .from("profiles")
    .select("id, email, display_name, avatar_id, instrument")
    .eq("invite_code", code.trim().toLowerCase())
    .maybeSingle();
  if (error) throw error;
  return data;
}

// ── Friendships ──────────────────────────────────────

export async function fetchFriendships() {
  var { data, error } = await supabase
    .from("friendships")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function sendFriendRequest(requesterId, recipientId) {
  // Check if friendship already exists in either direction
  var { data: existing } = await supabase
    .from("friendships")
    .select("id, status")
    .or(
      "and(requester_id.eq." + requesterId + ",recipient_id.eq." + recipientId + ")," +
      "and(requester_id.eq." + recipientId + ",recipient_id.eq." + requesterId + ")"
    );
  if (existing && existing.length > 0) {
    var f = existing[0];
    if (f.status === "accepted") throw new Error("Already friends!");
    if (f.status === "pending") throw new Error("Friend request already pending.");
    if (f.status === "declined") {
      // Re-send: update to pending
      var { error: updateErr } = await supabase
        .from("friendships")
        .update({ status: "pending", updated_at: new Date().toISOString() })
        .eq("id", f.id);
      if (updateErr) throw updateErr;
      return;
    }
  }
  var { error } = await supabase.from("friendships").insert({
    requester_id: requesterId,
    recipient_id: recipientId,
    status: "pending",
  });
  if (error) throw error;
}

export async function respondToFriendRequest(friendshipId, accept) {
  var { error } = await supabase
    .from("friendships")
    .update({
      status: accept ? "accepted" : "declined",
      updated_at: new Date().toISOString(),
    })
    .eq("id", friendshipId);
  if (error) throw error;
}

export async function removeFriendship(friendshipId) {
  var { error } = await supabase.from("friendships").delete().eq("id", friendshipId);
  if (error) throw error;
}

// Get profiles for all friend user IDs
export async function fetchFriendProfiles(friendUserIds) {
  if (!friendUserIds || friendUserIds.length === 0) return [];
  var { data, error } = await supabase
    .from("profiles")
    .select("id, email, display_name, avatar_id, instrument")
    .in("id", friendUserIds);
  if (error) throw error;
  return data || [];
}

// ── Activity Feed ────────────────────────────────────

export async function logActivity(userId, eventType, eventData) {
  var { error } = await supabase.from("activity_feed").insert({
    user_id: userId,
    event_type: STORED_ACTIVITY[eventType] || eventType,
    event_data: activityToStore(eventData),
  });
  // Don't throw — activity logging shouldn't break the main flow
  if (error) console.error("Activity log error:", error);
}

export async function fetchActivityFeed(limit) {
  var lim = limit || 50;
  var { data, error } = await supabase
    .from("activity_feed")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(lim);
  if (error) throw error;
  return (data || []).map(activityFromStore);
}

// ── Encouragements ───────────────────────────────────

export async function sendEncouragement(fromId, toId, message, eventId) {
  var { error } = await supabase.from("encouragements").insert({
    from_id: fromId,
    to_id: toId,
    message: message,
    audition_id: eventId || null,
  });
  if (error) throw error;
}

export async function fetchMyEncouragements() {
  var userId = (await supabase.auth.getUser()).data.user.id;
  var { data, error } = await supabase
    .from("encouragements")
    .select("*")
    .or("from_id.eq." + userId + ",to_id.eq." + userId)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw error;
  return data || [];
}

export async function markEncouragementRead(id) {
  var { error } = await supabase
    .from("encouragements")
    .update({ read: true })
    .eq("id", id);
  if (error) throw error;
}

export async function markAllEncouragmentsRead(userId) {
  var { error } = await supabase
    .from("encouragements")
    .update({ read: true })
    .eq("to_id", userId)
    .eq("read", false);
  if (error) throw error;
}

// ── Push Subscriptions ───────────────────────────────

export async function savePushSubscription(userId, subscription) {
  var keys = subscription.toJSON().keys;
  var { error } = await supabase.from("push_subscriptions").upsert(
    {
      user_id: userId,
      endpoint: subscription.endpoint,
      p256dh: keys.p256dh,
      auth: keys.auth,
    },
    { onConflict: "user_id,endpoint" }
  );
  if (error) throw error;
}

export async function removePushSubscription(userId, endpoint) {
  var { error } = await supabase
    .from("push_subscriptions")
    .delete()
    .eq("user_id", userId)
    .eq("endpoint", endpoint);
  if (error) throw error;
}
