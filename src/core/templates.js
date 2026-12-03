// Template registry.
//
// Prova's core only knows about "events" (something with a date that a person
// is preparing for) and "items" (the material they prepare). Everything a
// particular audience sees on top of that — the words, the sections of the
// app, the kinds of event on offer, starter lists, checklists, suggested
// milestones, reflection prompts and the coach's tone — comes from a template.
//
// To add a template, drop a file in src/templates/ that default-exports one.
// It is picked up here automatically; nothing in the core needs to change.

import { st } from "./status";

var modules = import.meta.glob("../templates/*.js", { eager: true });

var TEMPLATES = {};
var KIND_HOME = {}; // kind id → template id
Object.keys(modules).forEach(function (path) {
  var t = modules[path].default;
  if (!t || !t.id) return;
  TEMPLATES[t.id] = t;
  Object.keys(t.kinds).forEach(function (k) { KIND_HOME[k] = t.id; });
});

var FALLBACK_TEMPLATE = TEMPLATES.other ? "other" : Object.keys(TEMPLATES)[0];

export var TEMPLATE_ORDER = Object.keys(TEMPLATES).sort(function (a, b) {
  return (TEMPLATES[a].order || 99) - (TEMPLATES[b].order || 99);
});

export function listTemplates() {
  return TEMPLATE_ORDER.map(function (id) { return TEMPLATES[id]; });
}

export function getTemplate(id) {
  return TEMPLATES[id] || TEMPLATES[FALLBACK_TEMPLATE];
}

// ── A person's own edits ─────────────────────────────────────────────
// Requirements differ by state, school and year, so every kind's starter
// list, checklist and milestones can be edited, and people can add kinds of
// their own. Those edits live in settings and are layered on here.
var custom = { overrides: {}, kinds: [], milestoneTemplates: {} };

export function setCustomizations(settings) {
  settings = settings || {};
  custom = {
    overrides: settings.kindOverrides || {},
    kinds: settings.customKinds || [],
    milestoneTemplates: settings.milestoneTemplates || {},
  };
}

function customKind(id) {
  return custom.kinds.find(function (k) { return k.id === id; });
}

export function templateIdForKind(kindId) {
  var ck = customKind(kindId);
  if (ck) return TEMPLATES[ck.templateId] ? ck.templateId : FALLBACK_TEMPLATE;
  return KIND_HOME[kindId] || null;
}

function baseKind(kindId) {
  var ck = customKind(kindId);
  if (ck) {
    var tpl = getTemplate(ck.templateId);
    var parent = tpl.kinds[ck.basedOn] || tpl.kinds[tpl.kindOrder[0]];
    return { ...parent, id: ck.id, label: ck.label, short: ck.label, custom: true, basedOn: parent.id };
  }
  var home = KIND_HOME[kindId];
  return home ? TEMPLATES[home].kinds[kindId] : null;
}

export function resolveKind(kindId, templateId) {
  var k = baseKind(kindId);
  if (!k) {
    var tpl = getTemplate(templateId);
    k = tpl.kinds[tpl.kindOrder[0]];
  }
  var o = custom.overrides[k.id];
  if (o) {
    k = { ...k };
    if (o.starterItems) k.starterItems = o.starterItems;
    if (o.checklist) k.checklist = o.checklist;
  }
  var m = custom.milestoneTemplates[k.id];
  if (m && m.length) k = { ...k, milestones: m };
  return k;
}

// The shipped version of a kind, ignoring the person's edits.
export function shippedKind(kindId) {
  return baseKind(kindId);
}

export function kindsForTemplate(templateId) {
  var tpl = getTemplate(templateId);
  var own = custom.kinds.filter(function (k) { return k.templateId === tpl.id; }).map(function (k) { return k.id; });
  return tpl.kindOrder.concat(own).map(function (id) { return resolveKind(id, tpl.id); });
}

export function defaultKindId(templateId) {
  return getTemplate(templateId).kindOrder[0];
}

// ── Reading an event through its template ────────────────────────────
export function templateOf(ev) {
  return getTemplate((ev && templateIdForKind(ev.kind)) || (ev && ev.templateId) || FALLBACK_TEMPLATE);
}

export function getKind(ev) {
  return resolveKind(ev && ev.kind, ev && ev.templateId);
}

function ownLabel(ev) {
  var k = getKind(ev);
  return k.selfLabelled && ev && ev.customLabel && ev.customLabel.trim() ? ev.customLabel.trim() : "";
}

export function kindLabel(ev) { return ownLabel(ev) || getKind(ev).label; }
export function kindShort(ev) { return ownLabel(ev) || getKind(ev).short; }
export function kindNoun(ev) { return ownLabel(ev).toLowerCase() || getKind(ev).noun; }

export function statusOptions(ev) {
  var opts = getKind(ev).statuses.map(function (s) { return s.value; });
  if (ev && ev.status && opts.indexOf(ev.status) < 0) opts.push(ev.status);
  return opts;
}

export function statusInfo(ev) {
  var k = getKind(ev);
  var status = (ev && ev.status) || k.statuses[0].value;
  var found = k.statuses.find(function (s) { return s.value === status; });
  if (found) return found;
  // A status this kind doesn't list (older data, or the kind changed).
  return st(status, (ev && ev.phase) || "done");
}

export function phaseOf(ev) { return statusInfo(ev).phase; }
export function isActive(ev) { return phaseOf(ev) === "active"; }
export function statusTone(ev) { return statusInfo(ev).tone; }

// The first status of a given phase, used when stored data only records the phase.
export function statusForPhase(ev, phase) {
  var found = getKind(ev).statuses.find(function (s) { return s.phase === phase; });
  return found ? found.value : null;
}

function uid(prefix, i) { return prefix + i + Math.random().toString(36).slice(2, 6); }

export function starterChecklist(kindId, templateId) {
  return (resolveKind(kindId, templateId).checklist || []).map(function (label, i) {
    return { id: uid("c", i), label: label, done: false };
  });
}

// Ready-made material for a new event of this kind (scales, étude, solo...).
export function starterItems(kindId, templateId) {
  return (resolveKind(kindId, templateId).starterItems || []).map(function (text, i) {
    return { id: uid("i", i), structured: false, freeText: text };
  });
}

export function milestoneTemplate(kindId, templateId) {
  return resolveKind(kindId, templateId).milestones || [];
}

// Dated deadlines among an event's details (application due, hearing...).
export function detailDeadlines(ev) {
  var d = (ev && ev.details) || {};
  return (getKind(ev).details || [])
    .filter(function (f) { return f.type === "date" && d[f.key]; })
    .map(function (f) { return { key: f.key, label: f.label, date: d[f.key] }; });
}

var BASE_REFLECTION_FIELDS = [
  { key: "wentWell", label: "What went well", placeholder: "What did you nail? What felt strong?" },
  { key: "didntGoWell", label: "What didn't go well", placeholder: "What fell apart or felt shaky?" },
  { key: "onStage", label: "How I felt on stage", placeholder: "Nerves? Confidence? Focus? Energy level?" },
  { key: "thatMorning", label: "What I did that day", placeholder: "Warm-up routine, food, travel, timing..." },
  { key: "sleepNightBefore", label: "How I slept the night before", placeholder: "Hours, quality, anything that helped or hurt..." },
  { key: "dayBefore", label: "What I did the day before", placeholder: "Practice, rest, travel, social, mental prep..." },
];
var GENERAL_NOTES = { key: "generalNotes", label: "General notes", placeholder: "Anything else worth remembering for next time..." };

export function reflectionFields(ev) {
  var tpl = templateOf(ev);
  var base = tpl.reflectionBase || BASE_REFLECTION_FIELDS;
  return base.concat(getKind(ev).reflections || []).concat([GENERAL_NOTES]);
}

// Words for the five readiness levels, which a template may simplify.
export var READINESS = ["Not Started", "Rough", "In Progress", "Nearly Ready", "Performance Ready"];
export function readinessWord(level, template) {
  var i = READINESS.indexOf(level);
  var words = template && template.readinessWords;
  return words && words[i] ? words[i] : level;
}
