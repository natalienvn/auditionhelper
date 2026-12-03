// The generic model: events (something with a date that a person prepares
// for) holding items (the material they prepare), plus preps, which group a
// person's events under one template. Nothing here knows what kind of event
// it is dealing with; that comes from the templates.

import {
  READINESS, getTemplate, templateIdForKind, statusInfo, statusForPhase,
  starterChecklist, starterItems, defaultKindId, milestoneTemplate,
} from "./templates";

export { READINESS };
export var RVAL = {};
READINESS.forEach(function(r, i) { RVAL[r] = i; });

export var DEFAULT_SETTINGS = {
  itemTimerMins: 20,
  sessionTimerMins: 120,
};

export function makeDefault() {
  return {
    events: [],
    practiceLog: [],
    readiness: {},
    settings: JSON.parse(JSON.stringify(DEFAULT_SETTINGS))
  };
}

export function gid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2,7);
}

export function daysUntil(d) {
  if (!d) return Infinity;
  var target = new Date(d + "T12:00:00");
  var now = new Date();
  now.setHours(0,0,0,0);
  target.setHours(0,0,0,0);
  return Math.ceil((target - now) / 864e5);
}

export function fmtDate(d) {
  if (!d) return "";
  return new Date(d + "T12:00:00").toLocaleDateString("en-US", {month:"short", day:"numeric", year:"numeric"});
}

export function localDateStr(dt) {
  var d = dt || new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

export function minsToHM(m) {
  var h = Math.floor(m / 60);
  var r = m % 60;
  if (!h) return r + "m";
  if (!r) return h + "h";
  return h + "h " + r + "m";
}

export function itemLabel(e) {
  if (!e.structured) return e.freeText;
  var s = e.piece;
  if (e.movement) s += " — " + e.movement;
  if (e.measures) s += " (mm. " + e.measures + ")";
  return s;
}

export function normItem(e) {
  return (e.structured ? e.piece + " " + e.movement : e.freeText).toLowerCase().replace(/\s+/g, " ").trim();
}

// Fuzzy matching: extract composer + work core (ignore movement/measures/reh markings)
export function itemCore(e) {
  var text = e.structured ? e.piece : e.freeText;
  return text.toLowerCase()
    .replace(/\b(mm?\.|measures?|reh\.?|rehearsal)\s*[a-z0-9\-–]+/gi, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function wordOverlap(a, b) {
  var wa = a.split(" ").filter(function(w) { return w.length > 2; });
  var wb = b.split(" ").filter(function(w) { return w.length > 2; });
  if (wa.length === 0 || wb.length === 0) return 0;
  var matches = 0;
  wa.forEach(function(w) { if (wb.indexOf(w) >= 0) matches++; });
  return matches / Math.max(wa.length, wb.length);
}

export function findFuzzyMatches(newItem, existingItems) {
  var newCore = itemCore(newItem);
  var results = [];
  existingItems.forEach(function(ex) {
    var exCore = itemCore(ex);
    var overlap = wordOverlap(newCore, exCore);
    if (overlap >= 0.5 && normItem(newItem) !== normItem(ex)) {
      results.push({item: ex, score: overlap});
    }
  });
  results.sort(function(a, b) { return b.score - a.score; });
  return results;
}

export function autoAbbrev(name) {
  if (!name) return "";
  var words = name.trim().split(/\s+/);
  var skip = ["the","of","for","and","in","at"];
  var letters = words.filter(function(w) { return skip.indexOf(w.toLowerCase()) < 0; }).map(function(w) { return w[0].toUpperCase(); });
  return letters.join("");
}

export function getShortName(a) {
  return a.shortName || autoAbbrev(a.title);
}

export function timeAgo(dateStr) {
  if (!dateStr) return "";
  var d = new Date(dateStr);
  var now = new Date();
  var diffMs = now - d;
  var diffMins = Math.floor(diffMs / 60000);
  if (diffMins < 1) return "just now";
  if (diffMins < 60) return diffMins + "m ago";
  var diffHrs = Math.floor(diffMins / 60);
  if (diffHrs < 24) return diffHrs + "h ago";
  var diffDays = Math.floor(diffHrs / 24);
  if (diffDays === 1) return "yesterday";
  if (diffDays < 7) return diffDays + "d ago";
  var dt2 = new Date(dateStr);
  return localDateStr(dt2).slice(5);
}


// ── Events ─────────────────────────────────────────────

export function newEvent(kindId, templateId, prepId) {
  var tpl = getTemplate(templateId || templateIdForKind(kindId));
  var kind = kindId || defaultKindId(tpl.id);
  var ev = {id: gid(), prepId: prepId || "", kind: kind, templateId: tpl.id, customLabel: "", title: "", shortName: "", date: "", location: "", status: "", stage: "", notes: "", items: starterItems(kind, tpl.id), details: {}, checklist: starterChecklist(kind, tpl.id)};
  ev.status = statusForPhase(ev, "active");
  return ev;
}

// Combine a stored event row with what settings.eventMeta holds for it.
export function hydrateEvent(row, meta, fallbackKind) {
  meta = meta || {};
  var ev = {
    id: row.id, title: row.title, shortName: row.shortName, date: row.date, location: row.location,
    stage: row.stage, notes: row.notes, items: row.items || [],
    kind: meta.kind || fallbackKind, prepId: meta.prepId || "", customLabel: meta.customLabel || "",
    details: meta.details || {}, checklist: meta.checklist || [],
  };
  ev.templateId = templateIdForKind(ev.kind) || meta.templateId || "";
  // Keep the richer status only while it still agrees with the stored phase.
  if (meta.status && statusInfo({...ev, status: meta.status}).phase === row.storedPhase) ev.status = meta.status;
  else ev.status = statusForPhase(ev, row.storedPhase) || row.storedStatus || statusForPhase(ev, "active");
  return ev;
}

// What settings.eventMeta keeps for an event. The noun and deadlines are
// spelled out so the reminder job can word notifications without templates.
export function metaFor(ev, noun, deadlines) {
  return {kind: ev.kind, templateId: ev.templateId || templateIdForKind(ev.kind) || "", prepId: ev.prepId || "", customLabel: ev.customLabel || "", status: ev.status, details: ev.details || {}, checklist: ev.checklist || [], noun: noun, deadlines: deadlines || []};
}

// ── Preps ──────────────────────────────────────────────
// A prep is one thing a person is getting ready for, set up from a template:
// {id, templateId, name}. Every event belongs to one prep.

export function newPrep(templateId, name) {
  var tpl = getTemplate(templateId);
  return {id: "p" + gid(), templateId: tpl.id, name: (name || "").trim() || tpl.prepName || tpl.label, createdAt: new Date().toISOString()};
}

// Give every event a prep, creating preps for events that predate them.
// Returns {preps, events, changed}.
export function assignPreps(preps, events) {
  preps = (preps || []).slice();
  var changed = false;
  var out = events.map(function(ev) {
    if (ev.prepId && preps.some(function(p) { return p.id === ev.prepId; })) return ev;
    var tid = getTemplate(templateIdForKind(ev.kind) || ev.templateId).id;
    var prep = preps.find(function(p) { return p.templateId === tid; });
    if (!prep) { prep = newPrep(tid); preps.push(prep); changed = true; }
    return {...ev, prepId: prep.id};
  });
  return {preps: preps, events: out, changed: changed};
}

// Dated milestones for an event from its kind's template (days before the date).
export function milestonesFromTemplate(ev) {
  if (!ev.date) return [];
  return milestoneTemplate(ev.kind, ev.templateId).map(function(m) {
    var dt = new Date(ev.date + "T12:00:00");
    dt.setDate(dt.getDate() - m.daysOut);
    return {id: gid(), label: m.label, date: localDateStr(dt), eventIds: [ev.id], completed: false, note: "", fromTemplate: true};
  }).filter(function(m) { return daysUntil(m.date) >= 0; });
}

// How ready an event's items are, 0–100.
export function readinessPct(ev, readiness) {
  var items = ev.items || [];
  if (!items.length) return 0;
  var sum = items.reduce(function(t, it) { return t + (RVAL[(readiness || {})[normItem(it)] || READINESS[0]] || 0); }, 0);
  return Math.round(sum / (items.length * (READINESS.length - 1)) * 100);
}
