import { useState, useEffect, useMemo, useRef } from "react";
import { supabase } from "./supabaseClient";
import { ProvaMark } from "./Brand";
import {
  fetchEvents, upsertEvent, deleteEventDB, legacyKind,
  fetchPracticeLog, insertPractice, deletePracticeDB, updatePracticeDB,
  fetchReadiness, upsertReadiness,
  fetchSettings, upsertSettings,
  fetchMyProfile, updateMyProfile, logActivity,
} from "./core/store";
import {
  listTemplates, getTemplate, setCustomizations, getKind, kindLabel, kindNoun, phaseOf, isActive, detailDeadlines,
} from "./core/templates";
import {
  DEFAULT_SETTINGS, makeDefault, daysUntil, fmtDate, itemLabel, normItem, getShortName, autoAbbrev,
  hydrateEvent, metaFor, newPrep, assignPreps, milestonesFromTemplate, readinessPct, READINESS,
} from "./core/model";
import { Btn, Inp, Badge, KindChip, Dynamic, Glyph, MultiRest, SectionHead, Modal, Avatar } from "./ui";
import {
  EventForm, OverlapMap, PrepPlanner, MilestonesTab, PracticeTab, ReflectionsTab, FriendsTab, ProfileTab,
  SettingsPanel, ConductorChat,
} from "./Sections";
import { StudioView } from "./Studio";

const SK = "aud-tracker-v4";
var ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];

var QUOTES = [
  "Simplicity is the final achievement. — Frédéric Chopin",
  "Music is enough for a lifetime, but a lifetime is not enough for music. — Sergei Rachmaninoff",
  "Without craftsmanship, inspiration is a mere reed shaken in the wind. — Johannes Brahms",
  "I never practice; I always play. — Wanda Landowska",
  "To play a wrong note is insignificant; to play without passion is inexcusable. — Ludwig van Beethoven",
  "I was obliged to be industrious. Whoever is equally industrious will succeed equally well. — J.S. Bach",
  "You have to practice to be the person you want to be on stage. — Renée Fleming",
  "The most perfect technique is that which is not noticed at all. — Pablo Casals",
  "Where there is devotion, there is always great music. — Nadia Boulanger",
  "You can't just play a piece. You have to become the piece. — Jacqueline du Pré",
  "The only way to do it is to do it. — Merce Cunningham",
  "Study the masters. And then leave them behind. — Gustav Mahler",
  "I am not afraid of storms, for I am learning how to sail my ship. — Louisa May Alcott",
];

function exportCSV(events) {
  var rows = [["Kind","Name","Short name","Date","Location","Status","Round","Notes","Material","Details","Checklist"]];
  events.forEach(function(a) {
    var ex = (a.items || []).map(function(e){return e.structured ? e.piece+"|"+e.movement+"|"+e.measures : e.freeText}).join("; ");
    var k = getKind(a);
    var det = k.details.filter(function(f){return (a.details || {})[f.key]}).map(function(f){return f.label + ": " + a.details[f.key]}).join("; ");
    var chk = (a.checklist || []).map(function(c){return (c.done ? "[x] " : "[ ] ") + c.label}).join("; ");
    rows.push([kindLabel(a), a.title, getShortName(a), a.date, a.location, a.status, a.stage, a.notes, ex, det, chk]);
  });
  var csv = rows.map(function(r){return r.map(function(c){return '"' + (c||"").replace(/"/g,'""') + '"'}).join(",")}).join("\n");
  var blob = new Blob([csv], {type:"text/csv"});
  var url = URL.createObjectURL(blob);
  var link = document.createElement("a");
  link.href = url;
  link.download = "prova-events.csv";
  link.click();
  URL.revokeObjectURL(url);
}

// ── Choosing what to prepare for ─────────────────────────
// Each template is shown as the cover of its own edition.
function TemplateCovers(props) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
      {listTemplates().map(function(t) {
        return (
          <button key={t.id} type="button" onClick={function(){props.onPick(t.id)}}
            className="group text-left flex flex-col justify-between min-h-44 p-4 border-2 border-gray-900 transition-transform hover:-translate-x-0.5 hover:-translate-y-0.5"
            style={{background: t.color, color: "#fffdf7", boxShadow: "4px 4px 0 var(--ink)"}}>
            <div className="flex items-start justify-between gap-2">
              <span className="caps opacity-80">Prova edition</span>
              <Glyph name={t.glyph} size={26} />
            </div>
            <div>
              <div className="h-px bg-current opacity-50 mb-2" />
              <div className="font-serif text-2xl font-bold leading-tight">{t.pick}</div>
              <div className="text-sm opacity-90 mt-1 leading-snug">{t.blurb}</div>
              <div className="h-px bg-current opacity-50 mt-2" />
            </div>
          </button>
        );
      })}
    </div>
  );
}

function Onboarding(props) {
  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-8 py-10 space-y-8">
      <div className="text-center space-y-3">
        <ProvaMark size={48} className="mx-auto" />
        <div className="caps text-gray-600">Welcome to Prova</div>
        <h1 className="text-4xl sm:text-6xl font-bold text-gray-900 leading-none">What are you preparing for?</h1>
        <p className="tempo text-lg text-gray-600">Pick one and Prova sets itself up for it. You can add more later.</p>
        <div className="staff max-w-xs mx-auto" />
      </div>
      <TemplateCovers onPick={props.onPick} />
      <div className="text-center border-t border-gray-300 pt-6 space-y-2">
        <p className="text-gray-700">Not preparing yourself?</p>
        <Btn variant="secondary" onClick={props.onSupporter}>I'm a teacher or parent following a student</Btn>
      </div>
      <p className="text-center"><button className="text-sm text-gray-500 underline underline-offset-2" onClick={props.onSignOut}>Sign out</button></p>
    </div>
  );
}

function PrepsDialog(props) {
  var [adding, setAdding] = useState(props.startAdding || props.preps.length === 0);
  var [renaming, setRenaming] = useState(null);
  var [name, setName] = useState("");
  return (
    <Modal title={adding ? "Add a prep" : "Your preps"} onClose={props.onClose} wide={adding}>
      {adding ? (
        <>
          <p className="text-gray-700">What else are you preparing for?</p>
          <TemplateCovers onPick={function(id){props.onAdd(id)}} />
          {props.preps.length > 0 && <Btn variant="ghost" onClick={function(){setAdding(false)}}>Back to your preps</Btn>}
        </>
      ) : (
        <>
          <ul className="border-y-2 border-gray-900 divide-y divide-gray-300">
            {props.preps.map(function(p) {
              var t = getTemplate(p.templateId);
              var n = props.counts[p.id] || 0;
              var current = p.id === props.activeId;
              return (
                <li key={p.id} className="py-3 flex items-center gap-3 flex-wrap">
                  <span className="w-9 h-11 flex items-center justify-center shrink-0 border border-gray-900" style={{background: t.color, color: "#fffdf7"}}><Glyph name={t.glyph} size={18} /></span>
                  {renaming === p.id ? (
                    <form className="flex-1 flex gap-2 min-w-48" onSubmit={function(e){e.preventDefault(); props.onRename(p.id, name); setRenaming(null)}}>
                      <input className="field flex-1" value={name} autoFocus aria-label="Prep name" onChange={function(e){setName(e.target.value)}} />
                      <Btn type="submit" variant="secondary" disabled={!name.trim()}>Save</Btn>
                    </form>
                  ) : (
                    <div className="flex-1 min-w-0">
                      <div className="font-serif text-xl font-bold text-gray-900 leading-tight truncate">{p.name}</div>
                      <div className="text-xs text-gray-500">{t.label} · {n} {n === 1 ? t.words.event : t.words.events}{current ? " · open now" : ""}</div>
                    </div>
                  )}
                  {renaming !== p.id && (
                    <div className="flex items-center gap-1">
                      {!current && <Btn variant="secondary" onClick={function(){props.onSwitch(p.id)}}>Open</Btn>}
                      <Btn variant="ghost" onClick={function(){setRenaming(p.id); setName(p.name)}}>Rename</Btn>
                      <Btn variant="danger" onClick={function(){props.onDelete(p)}}>Delete</Btn>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <Btn onClick={function(){setAdding(true)}}><Glyph name="plus" size={14} /> Add a prep</Btn>
        </>
      )}
    </Modal>
  );
}

// ── The contents list down the side ──────────────────────
function ProgramNav(props) {
  var tpl = props.template;
  var prep = props.prep;
  function Row(p) {
    var on = props.view === p.id;
    return (
      <button type="button" onClick={function(){props.onGo(p.id)}} aria-current={on ? "page" : undefined}
        className={"w-full flex items-baseline gap-3 text-left py-2 pr-2 border-l-4 pl-3 transition-colors " + (on ? "border-indigo-600 text-gray-900 font-bold bg-white" : "border-transparent text-gray-700 hover:border-gray-400 hover:text-gray-900")}>
        <span className="font-serif italic w-7 shrink-0 text-right text-gray-500">{p.numeral}</span>
        <span className="flex-1">{p.label}</span>
        {p.alert && <span className="w-2 h-2 rounded-full bg-indigo-600 self-center" aria-label="Something is due" />}
      </button>
    );
  }
  return (
    <nav className="flex flex-col gap-5 h-full" aria-label="Contents">
      <div className="flex items-center gap-2 px-1">
        <ProvaMark size={30} />
        <span className="font-serif text-2xl font-bold tracking-tight text-gray-900">Prova</span>
      </div>
      {prep && (
        <button type="button" onClick={props.onPreps} className="text-left p-3 border-2 border-gray-900 block w-full" style={{background: tpl.color, color: "#fffdf7", boxShadow: "3px 3px 0 var(--ink)"}} aria-label={"Now preparing " + prep.name + ". Switch, add or delete preps."}>
          <div className="flex items-center justify-between gap-2">
            <span className="caps opacity-80">Now preparing</span>
            <Glyph name={tpl.glyph} size={18} />
          </div>
          <div className="font-serif text-2xl font-bold leading-tight mt-1 break-words">{prep.name}</div>
          <div className="caps mt-2 underline underline-offset-4 decoration-1">Switch or add a prep</div>
        </button>
      )}
      {prep && (
        <div>
          <div className="caps text-gray-500 px-1 mb-1">Program</div>
          <Row id="home" numeral="" label="Overview" />
          {tpl.sections.map(function(s, i) {
            return <Row key={s.id} id={s.id} numeral={ROMAN[i] + "."} label={s.label} alert={s.id === "milestones" && props.milestoneAlert} />;
          })}
        </div>
      )}
      <div>
        <div className="caps text-gray-500 px-1 mb-1">You</div>
        <Row id="studio" numeral="" label={props.supporter ? "My students" : "Sharing"} />
        <Row id="friends" numeral="" label="Friends" />
        <Row id="profile" numeral="" label="Profile" />
        {prep && <Row id="settings" numeral="" label="Settings" />}
        {!prep && <button type="button" onClick={props.onPreps} className="w-full text-left py-2 pl-4 text-indigo-600 underline underline-offset-2">Start a prep of my own</button>}
      </div>
      <div className="mt-auto pt-4 border-t border-gray-300 flex items-center gap-3">
        <Avatar value={props.avatar} name={props.name} size={38} />
        <div className="min-w-0 flex-1">
          <div className="font-bold text-sm text-gray-900 truncate">{props.name || "You"}</div>
          <div className="text-xs text-gray-500 truncate">{props.email}</div>
          <div className="flex gap-3 mt-0.5">
            {prep && <button className="text-xs underline underline-offset-2 text-gray-600 hover:text-gray-900" onClick={props.onExport}>Export</button>}
            <button className="text-xs underline underline-offset-2 text-gray-600 hover:text-gray-900" onClick={props.onSignOut}>Sign out</button>
          </div>
        </div>
      </div>
    </nav>
  );
}

// ── One event in the list, set like an entry in a concert program ──
function EventEntry(props) {
  var a = props.event;
  var k = getKind(a);
  var d = daysUntil(a.date);
  var list = a.checklist || [];
  var doneCount = list.filter(function(c){return c.done}).length;
  var deadlines = detailDeadlines(a).filter(function(x){return daysUntil(x.date) >= 0});
  var textDetails = k.details.filter(function(f) { return f.type !== "date" && (a.details || {})[f.key]; });
  var dt = a.date ? new Date(a.date + "T12:00:00") : null;
  var active = isActive(a);
  var items = a.items || [];
  return (
    <article className={"sheet grid grid-cols-[4.5rem_1fr] sm:grid-cols-[6rem_1fr] " + (active ? "" : "opacity-80")}>
      <div className="border-r border-gray-900 p-2 sm:p-3 text-center flex flex-col items-center justify-start gap-0.5" style={active ? {background: "var(--accent)", color: "#fffdf7"} : null}>
        {dt ? (
          <>
            <span className="caps">{dt.toLocaleDateString("en-US", {month: "short"})}</span>
            <span className="font-serif font-bold leading-none text-4xl sm:text-5xl">{dt.getDate()}</span>
            <span className="text-xs opacity-80">{dt.getFullYear()}</span>
          </>
        ) : (<span className="caps mt-2">No date</span>)}
        {active && dt && d >= 0 && <span className="caps mt-2 pt-2 border-t border-current w-full">{d === 0 ? "Today" : d + (d === 1 ? " day" : " days")}</span>}
      </div>
      <div className="p-4 space-y-3 min-w-0">
        <div className="flex items-start justify-between gap-2 flex-wrap">
          <KindChip event={a} />
          <Badge event={a} />
        </div>
        <div>
          <h3 className="text-2xl font-bold text-gray-900 leading-tight break-words">{a.title}</h3>
          <p className="text-sm text-gray-600">{[a.location, a.stage].filter(Boolean).join(" · ")}</p>
        </div>
        {(deadlines.length > 0 || textDetails.length > 0) && (
          <dl className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
            {deadlines.map(function(x) { return (<div key={x.key}><dt className="inline text-gray-500">{x.label}: </dt><dd className={"inline " + (daysUntil(x.date) <= 7 ? "text-red-600 font-bold" : "text-gray-800")}>{fmtDate(x.date)}</dd></div>); })}
            {textDetails.map(function(f) { return (<div key={f.key}><dt className="inline text-gray-500">{f.label}: </dt><dd className="inline text-gray-800">{a.details[f.key]}</dd></div>); })}
          </dl>
        )}
        {items.length > 0 && (
          <ol className="border-t border-gray-300">
            {items.map(function(e) {
              return (
                <li key={e.id} className="flex items-baseline gap-3 border-b border-gray-200 py-1 text-sm">
                  <Dynamic level={(props.readiness || {})[normItem(e)] || READINESS[0]} className="w-7 text-sm" />
                  <span className="flex-1 text-gray-800">{itemLabel(e)}</span>
                </li>
              );
            })}
          </ol>
        )}
        {list.length > 0 && active && (
          <div className="flex items-center gap-3">
            <div className="flex-1 h-1.5 bg-gray-200"><div className="h-1.5 bg-gray-900 transition-all" style={{width: Math.round(doneCount / list.length * 100) + "%"}} /></div>
            <span className="text-xs text-gray-600 shrink-0">{props.template.simple ? "To-do" : "Checklist"} {doneCount} of {list.length}</span>
          </div>
        )}
        {a.notes && (<p className="tempo text-gray-600">{a.notes}</p>)}
        <div className="flex gap-1 -ml-2 flex-wrap">
          <Btn variant="ghost" onClick={props.onEdit}>Edit</Btn>
          {active && <Btn variant="ghost" onClick={props.onPlan}>{props.plannerLabel}</Btn>}
          {!active && props.onReflect && <Btn variant="ghost" onClick={props.onReflect}>Reflect</Btn>}
          <Btn variant="danger" onClick={props.onDelete}>Delete</Btn>
        </div>
      </div>
    </article>
  );
}

export default function App(props) {
  var session = props.session;
  var userId = session.user.id;

  var [data, setData] = useState(makeDefault());
  var [view, setView] = useState("home");
  var [kindFilter, setKindFilter] = useState("all");
  var settingsRef = useRef(null);
  var [editing, setEditing] = useState(null);
  var [loading, setLoading] = useState(true);
  var [loadError, setLoadError] = useState("");
  var [conductorMessages, setConductorMessages] = useState([]);
  var [showPast, setShowPast] = useState(false);
  var [menuOpen, setMenuOpen] = useState(false);
  var [prepsDialog, setPrepsDialog] = useState(null);
  var [inviteCode, setInviteCode] = useState("");
  var [remindersDismissed, setRemindersDismissed] = useState(false);

  var dailyQuote = useMemo(function() { return QUOTES[Math.floor(Math.random() * QUOTES.length)]; }, []);

  // Load everything on mount
  useEffect(function() {
    var cancelled = false;
    async function load() {
      try {
        var [rows, practiceLog, readiness, settings] = await Promise.all([
          fetchEvents(), fetchPracticeLog(), fetchReadiness(), fetchSettings(),
        ]);

        // Auto-migrate from localStorage if Supabase is empty (very old installs)
        var localRaw = null;
        try { localRaw = localStorage.getItem(SK); } catch { localRaw = null; }
        var localData = localRaw ? JSON.parse(localRaw) : null;
        if (rows.length === 0 && localData && localData.auditions && localData.auditions.length > 0) {
          for (var i = 0; i < localData.auditions.length; i++) {
            var old = localData.auditions[i];
            await upsertEvent(userId, {id: old.id, title: old.orchestra, shortName: old.shortName || autoAbbrev(old.orchestra), date: old.date, location: old.location, stage: old.round, notes: old.notes, items: old.excerpts}, "active");
          }
          try { localStorage.removeItem(SK); } catch { /* ignore */ }
          rows = await fetchEvents();
        }

        settings = settings || JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
        setCustomizations(settings);
        var metaMap = settings.eventMeta || {};
        var events = rows.map(function(row) { return hydrateEvent(row, metaMap[row.id], legacyKind()); });

        // Every event belongs to a prep. Events from before preps existed
        // are grouped into one prep per template.
        var grouped = assignPreps(settings.preps, events);
        if (grouped.changed) {
          settings = {...settings, preps: grouped.preps, activePrepId: settings.activePrepId || grouped.preps[0].id};
          upsertSettings(userId, settings).catch(function(e) { console.error("Couldn't save preps:", e); });
        }

        if (!cancelled) {
          settingsRef.current = settings;
          setData({events: grouped.events, practiceLog: practiceLog, readiness: readiness, settings: settings});
          if (!(settings.preps || []).length && settings.role === "supporter") setView("studio");
          setLoading(false);
        }

        fetchMyProfile().then(function(p) { if (p && !cancelled) setInviteCode(p.invite_code || ""); }).catch(function() {});
        syncProfile(settings.profile);
      } catch(err) {
        console.error("Failed to load data:", err);
        if (!cancelled) { setLoadError("Prova couldn't load your data. Check your connection and try again."); setLoading(false); }
      }
    }
    load();
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(function(err) { console.log("SW registration skipped:", err.message); });
    }
    return function() { cancelled = true; };
  }, []);

  function syncProfile(profile) {
    if (!profile) return;
    var displayName = ((profile.firstName || "") + (profile.lastName ? " " + profile.lastName : "")).trim();
    if (!displayName) return;
    var picture = profile.photo || profile.avatarId || "";
    updateMyProfile(userId, {display_name: displayName, avatar_id: picture, instrument: profile.instrument || ""}).catch(function(e) {
      console.log("Profile sync note:", e.message);
      // If the photo couldn't be stored there, fall back to the composer avatar.
      if (profile.photo) updateMyProfile(userId, {display_name: displayName, avatar_id: profile.avatarId || "", instrument: profile.instrument || ""}).catch(function() {});
    });
  }

  // Apply a change to the latest settings (not a stale render's copy) and save.
  async function patchSettings(fn) {
    var next = fn(settingsRef.current || data.settings || DEFAULT_SETTINGS);
    settingsRef.current = next;
    setCustomizations(next);
    setData(function(prev) { return {...prev, settings: next}; });
    await upsertSettings(userId, next);
    return next;
  }

  function patchQuietly(fn) {
    return patchSettings(fn).catch(function(err) { console.error("Save settings error:", err); alert("Couldn't save. Please try again."); });
  }

  var settings = data.settings || DEFAULT_SETTINGS;
  var preps = settings.preps || [];
  var prep = preps.find(function(p) { return p.id === settings.activePrepId; }) || preps[0] || null;
  var template = getTemplate(prep ? prep.templateId : "other");
  var supporter = settings.role === "supporter";

  // The whole app takes the cover colour of the prep that is open.
  useEffect(function() {
    document.documentElement.style.setProperty("--accent", prep ? template.color : "#7b1e2b");
  }, [prep, template]);

  var prepEvents = useMemo(function() {
    return data.events.filter(function(e) { return prep && e.prepId === prep.id; });
  }, [data.events, prep]);

  var sorted = useMemo(function() {
    return [...prepEvents].sort(function(a,b) {
      return (a.date ? new Date(a.date) : new Date("2099-01-01")) - (b.date ? new Date(b.date) : new Date("2099-01-01"));
    });
  }, [prepEvents]);

  var allMilestones = settings.milestonesList || [];
  function milestoneInPrep(m) {
    if (!prep) return false;
    var ids = m.eventIds || [];
    if (!ids.length) return !m.prepId || m.prepId === prep.id || !preps.some(function(p) { return p.id === m.prepId; });
    var known = ids.filter(function(id) { return data.events.some(function(e) { return e.id === id; }); });
    if (!known.length) return true;
    return known.some(function(id) { return prepEvents.some(function(e) { return e.id === id; }); });
  }
  var prepMilestones = allMilestones.filter(milestoneInPrep);

  var prepPractice = useMemo(function() {
    var mine = {}, all = {};
    prepEvents.forEach(function(e) { mine[e.id] = true; });
    data.events.forEach(function(e) { all[e.id] = true; });
    return data.practiceLog.filter(function(p) { return !p.eventId || mine[p.eventId] || !all[p.eventId]; });
  }, [data.practiceLog, data.events, prepEvents]);

  var milestoneAlert = prepMilestones.some(function(m) { return !m.completed && daysUntil(m.date) <= 7; });

  var urgentMilestones = prepMilestones.filter(function(m) {
    var d = daysUntil(m.date);
    return !m.completed && d >= -1 && d <= 3;
  }).sort(function(a, b) { return daysUntil(a.date) - daysUntil(b.date); });

  var customLabels = useMemo(function() {
    var seen = {};
    data.events.forEach(function(a) { if (getKind(a).selfLabelled && a.customLabel) seen[a.customLabel.trim()] = true; });
    return Object.keys(seen);
  }, [data.events]);

  // ── Preps ──────────────────────────────────────────────
  async function addPrep(templateId) {
    var p = newPrep(templateId);
    var existing = preps.filter(function(x) { return x.templateId === p.templateId; }).length;
    if (existing) p.name = p.name + " " + (existing + 1);
    await patchQuietly(function(s) { return {...s, preps: (s.preps || []).concat([p]), activePrepId: p.id}; });
    setPrepsDialog(null); setMenuOpen(false); setEditing(null); setKindFilter("all"); setView("home");
  }

  function switchPrep(id) {
    patchQuietly(function(s) { return {...s, activePrepId: id}; });
    setPrepsDialog(null); setMenuOpen(false); setEditing(null); setKindFilter("all"); setView("home");
    window.scrollTo({top: 0});
  }

  function renamePrep(id, name) {
    if (!name.trim()) return;
    patchQuietly(function(s) { return {...s, preps: (s.preps || []).map(function(p) { return p.id === id ? {...p, name: name.trim()} : p; })}; });
  }

  async function deletePrep(p) {
    var mine = data.events.filter(function(e) { return e.prepId === p.id; });
    var t = getTemplate(p.templateId);
    var msg = mine.length
      ? "Delete \"" + p.name + "\" and its " + mine.length + " " + (mine.length === 1 ? t.words.event : t.words.events) + "? Their checklists, milestones and reflections go too. This can't be undone."
      : "Delete \"" + p.name + "\"?";
    if (!window.confirm(msg)) return;
    for (var i = 0; i < mine.length; i++) await deleteEvent(mine[i].id, true);
    await patchQuietly(function(s) {
      var left = (s.preps || []).filter(function(x) { return x.id !== p.id; });
      return {...s, preps: left, activePrepId: s.activePrepId === p.id ? (left[0] ? left[0].id : "") : s.activePrepId, milestonesList: (s.milestonesList || []).filter(function(m) { return m.prepId !== p.id; })};
    });
    setView((settingsRef.current.preps || []).length ? "home" : (supporter ? "studio" : "home"));
  }

  // ── Events ─────────────────────────────────────────────
  async function saveEvent(a, opts) {
    opts = opts || {};
    try {
      a = {...a, prepId: a.prepId || (prep && prep.id) || "", templateId: a.templateId || template.id};
      var prev = data.events.find(function(x){return x.id === a.id});
      var isNew = !prev;
      await upsertEvent(userId, a, phaseOf(a));
      setData(function(d) {
        var exists = d.events.some(function(x){return x.id === a.id});
        return {...d, events: exists ? d.events.map(function(x){return x.id === a.id ? a : x}) : d.events.concat([a])};
      });
      if (!opts.quiet) setEditing(null);

      var seeded = opts.seedMilestones ? milestonesFromTemplate(a) : [];
      await patchSettings(function(s) {
        var next = {...s, eventMeta: {...(s.eventMeta || {}), [a.id]: metaFor(a, kindNoun(a), detailDeadlines(a).map(function(d) { return {label: d.label, date: d.date}; }))}};
        if (seeded.length) next.milestonesList = (s.milestonesList || []).concat(seeded);
        return next;
      });

      if (isNew) logActivity(userId, "event_added", {title: a.title, shortName: getShortName(a), typeLabel: kindLabel(a)});
      else if (prev.status !== a.status) logActivity(userId, "event_status", {title: a.title, status: a.status, shortName: getShortName(a), typeLabel: kindLabel(a)});
    } catch(err) {
      console.error("Save event error:", err);
      alert("Couldn't save. Please try again.");
    }
  }

  async function deleteEvent(id, skipConfirm) {
    var target = data.events.find(function(a){return a.id === id});
    if (!skipConfirm && !window.confirm("Delete " + (target ? "\"" + target.title + "\"" : "this") + "? This can't be undone.")) return;
    try {
      await deleteEventDB(id);
      // Only delete practice entries whose item isn't on any other event
      var others = data.events.filter(function(a){return a.id !== id});
      var otherKeys = {};
      others.forEach(function(a) { (a.items || []).forEach(function(e) { otherKeys[normItem(e)] = true; }); });
      var relatedLogs = data.practiceLog.filter(function(p) {
        if (p.eventId !== id) return false;
        if (target) {
          var ex = (target.items || []).find(function(e){return e.id === p.itemId});
          if (ex && otherKeys[normItem(ex)]) return false;
        }
        return true;
      });
      for (var i = 0; i < relatedLogs.length; i++) await deletePracticeDB(relatedLogs[i].id);
      var deleteIds = {};
      relatedLogs.forEach(function(p) { deleteIds[p.id] = true; });
      setData(function(prev) {
        return {...prev, events: prev.events.filter(function(a){return a.id !== id}), practiceLog: prev.practiceLog.filter(function(p){return !deleteIds[p.id]})};
      });
      await patchSettings(function(s) {
        var meta = {...(s.eventMeta || {})};
        delete meta[id];
        var refl = {...(s.reflections || {})};
        delete refl[id];
        // Milestones that were only for this event go with it.
        var ms = (s.milestonesList || []).filter(function(m) { var ids = m.eventIds || []; return !(ids.length === 1 && ids[0] === id); })
          .map(function(m) { return (m.eventIds || []).indexOf(id) >= 0 ? {...m, eventIds: m.eventIds.filter(function(x) { return x !== id; })} : m; });
        return {...s, eventMeta: meta, reflections: refl, milestonesList: ms};
      });
    } catch(err) {
      console.error("Delete event error:", err);
      alert("Couldn't delete. Please try again.");
    }
  }

  async function addPractice(entry) {
    try {
      await insertPractice(userId, entry);
      setData(function(prev) { return {...prev, practiceLog: [entry, ...prev.practiceLog]}; });
      logActivity(userId, "practice", {label: entry.label, title: entry.short || entry.title, minutes: entry.minutes});
    } catch(err) { console.error("Add practice error:", err); }
  }

  async function deletePractice(id) {
    try {
      await deletePracticeDB(id);
      setData(function(prev) { return {...prev, practiceLog: prev.practiceLog.filter(function(p){return p.id !== id})}; });
    } catch(err) { console.error("Delete practice error:", err); }
  }

  async function updatePractice(id, fields) {
    try {
      await updatePracticeDB(id, fields);
      setData(function(prev) {
        return {...prev, practiceLog: prev.practiceLog.map(function(p) {
          if (p.id !== id) return p;
          var updated = {...p};
          if (fields.minutes !== undefined) updated.minutes = fields.minutes;
          if (fields.note !== undefined) updated.note = fields.note;
          return updated;
        })};
      });
    } catch(err) { console.error("Update practice error:", err); }
  }

  async function setReadinessLevel(key, level) {
    try {
      await upsertReadiness(userId, key, level);
      setData(function(prev) { return {...prev, readiness: {...(prev.readiness || {}), [key]: level}}; });
    } catch(err) { console.error("Set readiness error:", err); }
  }

  // Settings screens send back their own copy; keep the fields other screens own.
  function updateSettings(s) {
    return patchQuietly(function(cur) {
      return {...cur, ...s, eventMeta: cur.eventMeta, milestonesList: cur.milestonesList, reflections: cur.reflections, preps: cur.preps, activePrepId: cur.activePrepId, sharing: cur.sharing, studio: cur.studio, role: cur.role};
    });
  }

  async function saveReflection(eventId, reflection) {
    await patchQuietly(function(s) { return {...s, reflections: {...(s.reflections || {}), [eventId]: reflection}}; });
    var ev = data.events.find(function(a){return a.id === eventId});
    logActivity(userId, "reflection", {title: ev ? ev.title : "", shortName: ev ? getShortName(ev) : ""});
  }

  // The milestones screen works on this prep's milestones; keep the rest.
  function saveMilestonesList(list) {
    var mine = {};
    prepMilestones.forEach(function(m) { mine[m.id] = true; });
    var tagged = list.map(function(m) { return (m.eventIds || []).length || m.prepId || !prep ? m : {...m, prepId: prep.id}; });
    return patchQuietly(function(s) {
      return {...s, milestonesList: (s.milestonesList || []).filter(function(m) { return !mine[m.id]; }).concat(tagged)};
    });
  }

  async function unifyItem(eventId, itemId, useItem) {
    var ev = data.events.find(function(a) { return a.id === eventId; });
    if (!ev) return;
    var items = ev.items.map(function(e) {
      if (e.id !== itemId) return e;
      if (useItem.structured) return {...e, structured: true, piece: useItem.piece, movement: useItem.movement || "", measures: e.measures || useItem.measures || "", freeText: ""};
      return {...e, structured: false, freeText: useItem.freeText, piece: "", movement: "", measures: ""};
    });
    await saveEvent({...ev, items: items}, {quiet: true});
  }

  async function saveProfile(profile) {
    await updateSettings({profile: profile});
    syncProfile(profile);
  }

  async function becomeSupporter() {
    await patchQuietly(function(s) { return {...s, role: "supporter"}; });
    setView("studio");
  }

  function handleSignOut() { supabase.auth.signOut(); }

  function go(id) {
    setView(id); setMenuOpen(false); setEditing(null);
    window.scrollTo({top: 0});
  }

  if (loading) {
    return (<div className="min-h-screen flex items-center justify-center"><p className="tempo text-xl text-gray-500">Tuning up…</p></div>);
  }
  if (loadError) {
    return (<div className="min-h-screen flex flex-col items-center justify-center gap-4 p-6 text-center"><p className="text-gray-800">{loadError}</p><Btn onClick={function(){window.location.reload()}}>Try again</Btn></div>);
  }

  // First launch: nothing set up yet.
  if (!prep && !supporter) {
    return <Onboarding onPick={addPrep} onSupporter={becomeSupporter} onSignOut={handleSignOut} />;
  }

  var profile = settings.profile || {};
  var myName = ((profile.firstName || "") + (profile.lastName ? " " + profile.lastName : "")).trim();
  var myPicture = profile.photo || profile.avatarId || "";
  var counts = {};
  data.events.forEach(function(e) { counts[e.prepId] = (counts[e.prepId] || 0) + 1; });
  var sections = prep ? template.sections : [];
  var sectionIndex = sections.findIndex(function(s) { return s.id === view; });
  var section = sectionIndex >= 0 ? sections[sectionIndex] : null;
  var plannerLabel = (sections.find(function(s) { return s.id === "planner"; }) || {label: "Plan"}).label;
  var hasReflections = sections.some(function(s) { return s.id === "reflections"; });
  var currentView = !prep && ["studio", "friends", "profile"].indexOf(view) < 0 ? "studio" : view;

  var nav = (
    <ProgramNav template={template} prep={prep} view={currentView} onGo={go} onPreps={function(){setPrepsDialog("list"); setMenuOpen(false)}}
      milestoneAlert={milestoneAlert} supporter={supporter} avatar={myPicture} name={myName} email={session.user.email}
      onExport={function(){exportCSV(data.events)}} onSignOut={handleSignOut} />
  );

  var titles = {studio: supporter && !(settings.sharing || []).length ? "My students" : "Sharing", friends: "Friends", profile: "Profile", settings: "Settings"};
  var nextUp = sorted.filter(function(a) { return isActive(a) && daysUntil(a.date) >= 0; })[0] || sorted.filter(isActive)[0];

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[17.5rem_1fr]">
      <aside className="hidden lg:block border-r-2 border-gray-900 bg-gray-50">
        <div className="sticky top-0 h-screen overflow-y-auto p-5">{nav}</div>
      </aside>

      <header className="lg:hidden sticky top-0 z-30 flex items-center gap-3 px-4 py-2.5 border-b-2 border-gray-900" style={{background: "var(--paper)"}}>
        <ProvaMark size={28} />
        <button type="button" className="flex-1 min-w-0 text-left" onClick={function(){setPrepsDialog("list")}} aria-label="Switch, add or delete preps">
          <span className="caps text-gray-500 block leading-tight">{prep ? "Now preparing" : "Prova"}</span>
          <span className="font-serif text-lg font-bold text-gray-900 leading-tight block truncate">{prep ? prep.name : titles.studio}</span>
        </button>
        <button type="button" className="key key-secondary !px-3" onClick={function(){setMenuOpen(true)}} aria-label="Open contents"><Glyph name="menu" size={16} /> Contents</button>
      </header>
      {menuOpen && (
        <div className="lg:hidden fixed inset-0 z-50 overflow-y-auto p-5" style={{background: "var(--paper)"}}>
          <button type="button" className="absolute top-4 right-4 text-xl p-2" onClick={function(){setMenuOpen(false)}} aria-label="Close contents">✕</button>
          {nav}
        </div>
      )}

      <main className="px-4 sm:px-8 lg:px-12 py-6 lg:py-10 pb-28 max-w-4xl w-full space-y-6">
        {currentView === "home" && prep && (
          <div className="space-y-8">
            <div className="text-center space-y-2 pt-2">
              <div className="caps text-indigo-600">{template.label}</div>
              <h1 className={"font-bold text-gray-900 leading-none break-words " + (prep.name.length > 16 ? "text-4xl sm:text-5xl" : "text-5xl sm:text-7xl")}>{prep.name}</h1>
              <p className="tempo text-lg text-gray-700">
                {(function() {
                  var isBirthday = false;
                  if (profile.birthday) {
                    var today = new Date(); var bday = new Date(profile.birthday + "T12:00:00");
                    isBirthday = today.getMonth() === bday.getMonth() && today.getDate() === bday.getDate();
                  }
                  var who = [profile.instrument ? "for " + profile.instrument.toLowerCase() : "", myName ? "prepared by " + myName : ""].filter(Boolean).join(", ");
                  return (isBirthday ? "Happy birthday! " : "") + (who || "Welcome back");
                })()}
              </p>
              <div className="staff staff-accent max-w-sm mx-auto" />
            </div>

            {urgentMilestones.length > 0 && !remindersDismissed && (
              <div className="border-2 border-gray-900 p-4 space-y-2" style={{background: "#f1e3ba"}}>
                <div className="flex items-center justify-between">
                  <span className="caps text-gray-900">Coming due</span>
                  <button onClick={function(){setRemindersDismissed(true)}} className="text-gray-700 hover:text-gray-900" aria-label="Dismiss">✕</button>
                </div>
                {urgentMilestones.map(function(m) {
                  var d = daysUntil(m.date);
                  return (
                    <div key={m.id} className="flex items-baseline gap-3 text-sm text-gray-900">
                      <span className={"font-bold w-20 shrink-0 " + (d <= 0 ? "text-red-700" : "")}>{d < 0 ? "Overdue" : d === 0 ? "Today" : d === 1 ? "Tomorrow" : "In " + d + " days"}</span>
                      <span>{m.label}</span>
                    </div>
                  );
                })}
                <button onClick={function(){go("milestones")}} className="text-sm underline underline-offset-2 font-bold">See them all</button>
              </div>
            )}

            {nextUp ? (
              <section className="sheet p-5 sm:p-7 grid sm:grid-cols-[1fr_auto] gap-6 items-center">
                <div className="space-y-2 min-w-0">
                  <div className="caps text-gray-500">Next up</div>
                  <h2 className="text-3xl sm:text-4xl font-bold text-gray-900 leading-tight break-words">{nextUp.title}</h2>
                  <p className="text-gray-700">{[kindLabel(nextUp), nextUp.date ? fmtDate(nextUp.date) : "no date yet", nextUp.location].filter(Boolean).join(" · ")}</p>
                  {(nextUp.items || []).length > 0 && (
                    <p className="text-sm text-gray-600"><span className="font-serif text-xl font-bold text-gray-900">{readinessPct(nextUp, data.readiness)}%</span> ready across {nextUp.items.length} {nextUp.items.length === 1 ? template.words.item : template.words.items}</p>
                  )}
                  <div className="flex gap-3 flex-wrap pt-2">
                    <Btn onClick={function(){go("planner")}}>{template.simple ? "What should I practice?" : "Open the planner"}</Btn>
                    <Btn variant="secondary" onClick={function(){go("practice")}}>Log practice</Btn>
                  </div>
                </div>
                {nextUp.date && daysUntil(nextUp.date) >= 0 && <MultiRest days={daysUntil(nextUp.date)} big width={150} className="justify-self-center" />}
              </section>
            ) : (
              <section className="sheet p-6 sm:p-8 text-center space-y-3">
                <h2 className="text-3xl font-bold text-gray-900">{template.simple ? "What's your first event?" : "Nothing on the stand yet"}</h2>
                <p className="text-gray-700">{template.simple ? "Add the audition or festival you're getting ready for and Prova will set up what to practice." : "Add your first " + template.words.event + " and Prova sets up the prep that fits it."}</p>
                <Btn onClick={function(){setView("events"); setEditing("new")}}><Glyph name="plus" size={14} /> Add {/^[aeiou]/i.test(template.words.event) ? "an" : "a"} {template.words.event}</Btn>
              </section>
            )}

            <section>
              <div className="caps text-gray-500 mb-2">Program</div>
              <ol className="border-t-2 border-gray-900">
                {sections.map(function(s, i) {
                  var note = s.id === "events" ? prepEvents.filter(isActive).length + " upcoming"
                    : s.id === "milestones" ? prepMilestones.filter(function(m){return !m.completed}).length + " to go"
                    : s.id === "practice" ? prepPractice.filter(function(p){return daysUntil(p.date) > -7}).reduce(function(t,p){return t + p.minutes}, 0) + " min this week"
                    : "";
                  return (
                    <li key={s.id}>
                      <button type="button" onClick={function(){go(s.id)}} className="w-full flex items-baseline gap-4 py-3 border-b border-gray-300 text-left hover:bg-white transition-colors px-1">
                        <span className="font-serif italic text-xl w-10 text-right text-gray-500">{ROMAN[i]}.</span>
                        <span className="font-serif text-2xl font-bold text-gray-900 flex-1">{s.label}</span>
                        <span className="text-sm text-gray-600">{note}</span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </section>

            {template.audience === "student" && !(settings.sharing || []).length && (
              <section className="border border-dashed border-gray-500 p-4 flex items-center justify-between gap-3 flex-wrap">
                <p className="text-gray-800">Want your teacher or a parent to see how it's going?</p>
                <Btn variant="secondary" onClick={function(){go("studio")}}>Share my progress</Btn>
              </section>
            )}
            <p className="tempo text-center text-gray-500 max-w-xl mx-auto">{dailyQuote}</p>
          </div>
        )}

        {section && (
          <SectionHead kicker={prep.name + " · " + ROMAN[sectionIndex] + "."} title={section.label}
            right={section.id === "events" && !editing ? <Btn onClick={function(){setEditing("new")}}><Glyph name="plus" size={14} /> Add</Btn> : null} />
        )}
        {!section && currentView !== "home" && <SectionHead kicker="You" title={titles[currentView]} />}

        {currentView === "events" && prep && (
          <div className="space-y-5">
            {editing && (
              <EventForm key={editing} template={template} prepId={prep.id}
                initial={editing === "new" ? null : data.events.find(function(a){return a.id === editing})}
                defaultKind={kindFilter !== "all" ? kindFilter : undefined}
                onSave={saveEvent} onCancel={function(){setEditing(null)}} allEvents={data.events} customLabels={customLabels} />
            )}
            {(function() {
              var present = [];
              sorted.forEach(function(a) { var id = getKind(a).id; if (present.indexOf(id) < 0) present.push(id); });
              var filter = present.indexOf(kindFilter) >= 0 ? kindFilter : "all";
              var shown = filter === "all" ? sorted : sorted.filter(function(a) { return getKind(a).id === filter; });
              var activeSorted = shown.filter(isActive);
              var pastSorted = shown.filter(function(a) { return !isActive(a); });
              function entry(a) {
                return (<EventEntry key={a.id} event={a} template={template} readiness={data.readiness} plannerLabel={plannerLabel}
                  onEdit={function(){setEditing(a.id); window.scrollTo({top:0,behavior:"smooth"})}} onPlan={function(){go("planner")}}
                  onReflect={hasReflections ? function(){go("reflections")} : null} onDelete={function(){deleteEvent(a.id)}} />);
              }
              if (prepEvents.length === 0) {
                if (editing) return null;
                return (
                  <div className="sheet p-8 text-center space-y-3">
                    <p className="tempo text-xl text-gray-700">{template.simple ? "No events yet." : "Nothing on the stand yet."}</p>
                    <Btn onClick={function(){setEditing("new")}}><Glyph name="plus" size={14} /> Add {/^[aeiou]/i.test(template.words.event) ? "an" : "a"} {template.words.event}</Btn>
                  </div>
                );
              }
              return (
                <>
                  {present.length > 1 && (
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={function(){setKindFilter("all")}} aria-pressed={filter === "all"} className={"px-3 py-1 text-sm border " + (filter === "all" ? "bg-gray-900 text-white border-gray-900 font-bold" : "border-gray-300 text-gray-700")}>All ({sorted.length})</button>
                      {present.map(function(id) {
                        var k = getKind({kind: id, templateId: template.id});
                        var n = sorted.filter(function(a){return getKind(a).id === id}).length;
                        return (<button key={id} type="button" onClick={function(){setKindFilter(id)}} aria-pressed={filter === id} className={"px-3 py-1 text-sm border " + (filter === id ? "bg-indigo-600 text-white border-gray-900 font-bold" : "border-gray-300 text-gray-700")}>{k.short} ({n})</button>);
                      })}
                    </div>
                  )}
                  <OverlapMap events={shown} />
                  {activeSorted.map(entry)}
                  {activeSorted.length === 0 && pastSorted.length > 0 && (<p className="tempo text-gray-500 text-center py-4">Nothing upcoming here right now.</p>)}
                  {pastSorted.length > 0 && (
                    <div className="pt-2">
                      <button onClick={function(){setShowPast(!showPast)}} aria-expanded={showPast} className="flex items-center gap-3 text-gray-600 hover:text-gray-900 w-full">
                        <div className="flex-1 border-t border-gray-400" />
                        <span className="caps shrink-0">{showPast ? "Hide" : "Show"} past ({pastSorted.length})</span>
                        <div className="flex-1 border-t border-gray-400" />
                      </button>
                      {showPast && <div className="space-y-5 mt-5">{pastSorted.map(entry)}</div>}
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        )}

        {currentView === "planner" && prep && (
          <PrepPlanner template={template} events={prepEvents} readiness={data.readiness || {}} onSetReadiness={setReadinessLevel} practiceLog={prepPractice} settings={settings} milestones={prepMilestones} onSwitchTab={go} onUnifyItem={unifyItem} onSaveEvent={saveEvent} />
        )}
        {currentView === "milestones" && prep && (
          <MilestonesTab template={template} events={prepEvents} milestones={prepMilestones} onSaveMilestones={saveMilestonesList} settings={settings} />
        )}
        {currentView === "practice" && prep && (
          <PracticeTab template={template} events={prepEvents} practiceLog={prepPractice} onAdd={addPractice} onDelete={deletePractice} onUpdate={updatePractice} settings={settings} />
        )}
        {currentView === "reflections" && prep && (
          <ReflectionsTab template={template} events={prepEvents} reflections={settings.reflections || {}} onSave={saveReflection} />
        )}
        {currentView === "studio" && (
          <StudioView settings={settings} userId={userId} inviteCode={inviteCode} onPatch={patchQuietly} />
        )}
        {currentView === "friends" && (
          <FriendsTab userId={userId} userEmail={session.user.email} userSettings={settings} />
        )}
        {currentView === "profile" && (
          <ProfileTab template={prep ? template : null} profile={profile} onSave={saveProfile} />
        )}
        {currentView === "settings" && prep && (
          <SettingsPanel key={prep.id} template={template} settings={settings} onUpdate={updateSettings} userId={userId} />
        )}

        {prep && ["home", "events", "practice", "planner", "milestones"].indexOf(currentView) >= 0 && (
          <ConductorChat template={template} events={prepEvents} practiceLog={prepPractice} readiness={data.readiness || {}} messages={conductorMessages} onSetMessages={setConductorMessages} />
        )}
      </main>

      {prepsDialog && (
        <PrepsDialog preps={preps} activeId={prep ? prep.id : ""} counts={counts} startAdding={prepsDialog === "add"}
          onClose={function(){setPrepsDialog(null)}} onAdd={addPrep} onSwitch={switchPrep} onRename={renamePrep} onDelete={deletePrep} />
      )}
    </div>
  );
}
