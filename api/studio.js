// Server route for the things one person may see or store on another's
// behalf: a teacher's or parent's view of a student, pending invitations, and
// profile photos.
//
// Every request carries the caller's Supabase session token, which is checked
// here. A student's data is only ever returned to someone the student has
// added under "Who can see my progress" (settings.sharing), and only the
// parts they were told about when they agreed: events, what they are
// preparing and how ready it is, checklists, milestones and practice minutes.
// Notes, reflections and messages are never sent.

import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const AVATAR_BUCKET = "avatars";
const MAX_PHOTO_BYTES = 400 * 1024;

function send(res, status, body) {
  res.status(status).json(body);
}

async function roster(db, me) {
  // Students whose sharing list names the caller.
  var { data: rows, error } = await db
    .from("user_settings")
    .select("user_id, settings")
    .contains("settings", { sharing: [{ id: me.id }] });
  if (error) throw error;
  var students = [];
  for (var i = 0; i < (rows || []).length; i++) {
    var row = rows[i];
    var s = row.settings || {};
    var grant = (s.sharing || []).find(function (g) { return g.id === me.id && g.consentAt; });
    if (!grant) continue;
    var since = new Date(Date.now() - 28 * 864e5).toISOString().slice(0, 10);
    var [profile, events, readiness, practice] = await Promise.all([
      db.from("profiles").select("id, display_name, avatar_id, instrument").eq("id", row.user_id).maybeSingle(),
      db.from("auditions").select("id, orchestra, short_name, date, location, status, round, excerpts").eq("user_id", row.user_id),
      db.from("readiness").select("excerpt_key, level").eq("user_id", row.user_id),
      db.from("practice_log").select("id, excerpt_id, audition_id, label, orchestra, short_name, minutes, date").eq("user_id", row.user_id).gte("date", since),
    ]);
    // Only the parts of the settings the student agreed to share.
    var meta = {};
    Object.keys(s.performanceMeta || {}).forEach(function (id) {
      var m = s.performanceMeta[id] || {};
      meta[id] = { type: m.type, templateId: m.templateId, prepId: m.prepId, customLabel: m.customLabel, status: m.status, checklist: m.checklist || [], deadlines: m.deadlines || [], noun: m.noun };
    });
    students.push({
      id: row.user_id,
      since: grant.consentAt,
      relation: grant.relation || "teacher",
      profile: profile.data || { id: row.user_id },
      events: events.data || [],
      readiness: readiness.data || [],
      practice: practice.data || [],
      settings: {
        performanceMeta: meta,
        preps: s.preps || [],
        customKinds: s.customKinds || [],
        milestonesList: (s.milestonesList || []).map(function (m) { return { id: m.id, label: m.label, date: m.date, auditionIds: m.auditionIds || [], completed: !!m.completed }; }),
      },
    });
  }
  return { students: students };
}

// People who have invited the caller (by email) to share their progress.
async function invites(db, me) {
  var email = (me.email || "").toLowerCase();
  if (!email) return { invites: [] };
  var { data: rows, error } = await db
    .from("user_settings")
    .select("user_id, settings")
    .contains("settings", { studio: { invites: [{ email: email }] } });
  if (error) throw error;
  var out = [];
  for (var i = 0; i < (rows || []).length; i++) {
    var studio = (rows[i].settings || {}).studio || {};
    var { data: p } = await db.from("profiles").select("id, display_name, email, avatar_id").eq("id", rows[i].user_id).maybeSingle();
    out.push({ id: rows[i].user_id, name: (p && p.display_name) || studio.name || "", email: (p && p.email) || "", avatar: (p && p.avatar_id) || "", relation: studio.relation || "teacher", studioName: studio.name || "" });
  }
  return { invites: out };
}

async function avatar(db, me, body) {
  var m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(body.image || "");
  if (!m) return { status: 400, error: "That isn't a picture." };
  var bytes = Buffer.from(m[2], "base64");
  if (bytes.length > MAX_PHOTO_BYTES) return { status: 413, error: "That picture is too large." };
  var { data: buckets } = await db.storage.listBuckets();
  if (!(buckets || []).some(function (b) { return b.name === AVATAR_BUCKET; })) {
    var made = await db.storage.createBucket(AVATAR_BUCKET, { public: true, fileSizeLimit: MAX_PHOTO_BYTES, allowedMimeTypes: ["image/jpeg", "image/png", "image/webp"] });
    if (made.error && !/exist/i.test(made.error.message)) throw made.error;
  }
  var ext = m[1] === "jpeg" ? "jpg" : m[1];
  var path = me.id + "/" + Date.now().toString(36) + "." + ext;
  var up = await db.storage.from(AVATAR_BUCKET).upload(path, bytes, { contentType: "image/" + m[1], upsert: true });
  if (up.error) throw up.error;
  // Remove the person's older pictures.
  var { data: old } = await db.storage.from(AVATAR_BUCKET).list(me.id);
  var stale = (old || []).map(function (f) { return me.id + "/" + f.name; }).filter(function (p) { return p !== path; });
  if (stale.length) await db.storage.from(AVATAR_BUCKET).remove(stale);
  return { url: db.storage.from(AVATAR_BUCKET).getPublicUrl(path).data.publicUrl };
}

export default async function handler(req, res) {
  if (req.method !== "POST") return send(res, 405, { error: "Use POST." });
  if (!supabaseUrl || !serviceKey) return send(res, 503, { error: "This isn't switched on for this site yet." });

  var token = (req.headers["authorization"] || "").replace(/^Bearer\s+/i, "");
  if (!token) return send(res, 401, { error: "Please sign in." });

  var db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  var { data: auth, error: authErr } = await db.auth.getUser(token);
  if (authErr || !auth || !auth.user) return send(res, 401, { error: "Please sign in again." });
  var me = auth.user;

  var body = req.body || {};
  if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }

  try {
    var out;
    if (body.action === "roster") out = await roster(db, me);
    else if (body.action === "invites") out = await invites(db, me);
    else if (body.action === "avatar") out = await avatar(db, me, body);
    else if (body.action === "health") out = { ok: true };
    else return send(res, 400, { error: "Unknown request." });
    if (out && out.error) return send(res, out.status || 400, { error: out.error });
    return send(res, 200, out);
  } catch (err) {
    console.error("studio route error:", err);
    return send(res, 500, { error: "Something went wrong. Please try again." });
  }
}
