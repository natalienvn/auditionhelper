import { useState, useEffect, useMemo, useRef } from "react";
import { supabase } from "./supabaseClient";
import { ProvaWordmark } from "./Brand";
import {
  fetchAuditions, upsertAudition, deleteAuditionDB,
  fetchPracticeLog, insertPractice, deletePracticeDB, updatePracticeDB,
  fetchReadiness, upsertReadiness,
  fetchSettings, upsertSettings,
  savePushSubscription, removePushSubscription,
  // Friends feature
  fetchMyProfile, updateMyProfile,
  searchUserByEmail, searchUserByInviteCode,
  fetchFriendships, sendFriendRequest, respondToFriendRequest, removeFriendship, fetchFriendProfiles,
  logActivity, fetchActivityFeed,
  sendEncouragement, fetchMyEncouragements, markEncouragementRead, markAllEncouragmentsRead,
} from "./supabaseData";
import {
  PERFORMANCE_TYPES, TYPE_ORDER, normalizeTypeId, getType, typeLabel, typeShort, typeNoun,
  statusOptions, statusInfo, isActive, baseStatus, statusClasses, defaultChecklist,
  milestoneTemplate, detailDeadlines, reflectionFields,
} from "./performanceTypes";

const SK = "aud-tracker-v4";
const READINESS = ["Not Started","Rough","In Progress","Nearly Ready","Performance Ready"];
const READINESS_COLORS = {
  "Not Started":"bg-red-100 text-red-700",
  "Rough":"bg-orange-100 text-orange-700",
  "In Progress":"bg-yellow-100 text-yellow-800",
  "Nearly Ready":"bg-blue-100 text-blue-700",
  "Performance Ready":"bg-green-100 text-green-700"
};
const RVAL = {"Not Started":0,"Rough":1,"In Progress":2,"Nearly Ready":3,"Performance Ready":4};

const VAPID_PUBLIC_KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY || "";

function urlBase64ToUint8Array(base64String) {
  var padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  var base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  var rawData = atob(base64);
  var outputArray = new Uint8Array(rawData.length);
  for (var i = 0; i < rawData.length; i++) outputArray[i] = rawData.charCodeAt(i);
  return outputArray;
}

async function subscribeToPush(userId) {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return null;
  if (!VAPID_PUBLIC_KEY) return null;
  try {
    var reg = await navigator.serviceWorker.ready;
    var sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
    });
    await savePushSubscription(userId, sub);
    return sub;
  } catch (err) {
    console.error("Push subscription failed:", err);
    return null;
  }
}

async function unsubscribeFromPush(userId) {
  if (!("serviceWorker" in navigator)) return;
  try {
    var reg = await navigator.serviceWorker.ready;
    var sub = await reg.pushManager.getSubscription();
    if (sub) {
      await removePushSubscription(userId, sub.endpoint);
      await sub.unsubscribe();
    }
  } catch (err) {
    console.error("Push unsubscribe failed:", err);
  }
}

async function getPushSubscription() {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return null;
  try {
    var reg = await navigator.serviceWorker.ready;
    return await reg.pushManager.getSubscription();
  } catch (err) {
    return null;
  }
}

const DEFAULT_SETTINGS = {
  excerptTimerMins: 20,
  sessionTimerMins: 120,
};

var API_KEY = import.meta.env.VITE_ANTHROPIC_API_KEY || "";

function gid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2,7);
}

function daysUntil(d) {
  if (!d) return Infinity;
  var target = new Date(d + "T12:00:00");
  var now = new Date();
  now.setHours(0,0,0,0);
  target.setHours(0,0,0,0);
  return Math.ceil((target - now) / 864e5);
}

function fmtDate(d) {
  if (!d) return "";
  return new Date(d + "T12:00:00").toLocaleDateString("en-US", {month:"short", day:"numeric", year:"numeric"});
}

function localDateStr(dt) {
  var d = dt || new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

function minsToHM(m) {
  var h = Math.floor(m / 60);
  var r = m % 60;
  if (!h) return r + "m";
  if (!r) return h + "h";
  return h + "h " + r + "m";
}

function excLabel(e) {
  if (!e.structured) return e.freeText;
  var s = e.piece;
  if (e.movement) s += " — " + e.movement;
  if (e.measures) s += " (mm. " + e.measures + ")";
  return s;
}

function normExcerpt(e) {
  return (e.structured ? e.piece + " " + e.movement : e.freeText).toLowerCase().replace(/\s+/g, " ").trim();
}

// Fuzzy matching: extract composer + work core (ignore movement/measures/reh markings)
function excerptCore(e) {
  var text = e.structured ? e.piece : e.freeText;
  return text.toLowerCase()
    .replace(/\b(mm?\.|measures?|reh\.?|rehearsal)\s*[a-z0-9\-–]+/gi, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function wordOverlap(a, b) {
  var wa = a.split(" ").filter(function(w) { return w.length > 2; });
  var wb = b.split(" ").filter(function(w) { return w.length > 2; });
  if (wa.length === 0 || wb.length === 0) return 0;
  var matches = 0;
  wa.forEach(function(w) { if (wb.indexOf(w) >= 0) matches++; });
  return matches / Math.max(wa.length, wb.length);
}

function findFuzzyMatches(newExcerpt, existingExcerpts) {
  var newCore = excerptCore(newExcerpt);
  var results = [];
  existingExcerpts.forEach(function(ex) {
    var exCore = excerptCore(ex);
    var overlap = wordOverlap(newCore, exCore);
    if (overlap >= 0.5 && normExcerpt(newExcerpt) !== normExcerpt(ex)) {
      results.push({excerpt: ex, score: overlap});
    }
  });
  results.sort(function(a, b) { return b.score - a.score; });
  return results;
}

function autoAbbrev(name) {
  if (!name) return "";
  var words = name.trim().split(/\s+/);
  var skip = ["the","of","for","and","in","at"];
  var letters = words.filter(function(w) { return skip.indexOf(w.toLowerCase()) < 0; }).map(function(w) { return w[0].toUpperCase(); });
  return letters.join("");
}

function getShortName(a) {
  return a.shortName || autoAbbrev(a.orchestra);
}

function loadData() { return null; }
function saveData(data) {}

// Merge a performance's saved type / label / outcome / details / checklist
// onto its row from the auditions table.
function applyMeta(a, meta) {
  meta = meta || {};
  var out = {...a, type: normalizeTypeId(meta.type || a.type), customLabel: meta.customLabel || "", details: meta.details || {}, checklist: meta.checklist || []};
  // Use the richer outcome only while it still agrees with the table's status.
  if (meta.status && statusInfo({type: out.type, status: meta.status}).base === a.status) out.status = meta.status;
  return out;
}

function makeDefault() {
  return {
    auditions: [],
    practiceLog: [],
    readiness: {},
    settings: JSON.parse(JSON.stringify(DEFAULT_SETTINGS))
  };
}

function timeAgo(dateStr) {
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

async function extractPDF(file) {
  var b64 = await new Promise(function(res, rej) {
    var r = new FileReader();
    r.onload = function() { res(r.result.split(",")[1]); };
    r.onerror = function() { rej(new Error("fail")); };
    r.readAsDataURL(file);
  });
  var resp = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": API_KEY,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true"
    },
    body: JSON.stringify({
      model: "claude-sonnet-4-20250514",
      max_tokens: 1000,
      messages: [{role: "user", content: [
        {type: "document", source: {type: "base64", media_type: "application/pdf", data: b64}},
        {type: "text", text: 'Extract all repertoire (pieces, movements and excerpts) from this audition, jury, competition or recital list. Return ONLY a JSON array, no markdown, no backticks. Each object: "piece" (composer and work), "movement" (or ""), "measures" (or "").'}
      ]}]
    })
  });
  var data = await resp.json();
  var text = (data.content || []).map(function(b){return b.text || ""}).join("");
  return JSON.parse(text.replace(/```json|```/g, "").trim());
}

function Badge(props) {
  var p = props.perf || {status: props.status};
  return (
    <span className={"text-xs font-medium px-2 py-0.5 rounded-full whitespace-nowrap " + statusClasses(p)}>
      {p.status}
    </span>
  );
}

function TypeChip(props) {
  var p = props.perf;
  var t = getType(p);
  return (
    <span className={"inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full whitespace-nowrap " + t.chip + " " + (props.className || "")}>
      <span aria-hidden="true">{t.icon}</span>{props.short ? typeShort(p) : typeLabel(p)}
    </span>
  );
}

// Small tag for a performance (used when tagging milestones, planner rows...)
function PerfTag(props) {
  var p = props.perf;
  var t = getType(p);
  var on = props.selected === undefined ? true : props.selected;
  var cls = on ? t.chip : "bg-gray-50 text-gray-400 ring-1 ring-inset ring-gray-200";
  var content = (<><span aria-hidden="true" className="mr-0.5">{t.icon}</span>{getShortName(p)}{props.suffix || ""}</>);
  if (props.onClick) {
    return (<button type="button" onClick={props.onClick} className={"text-xs px-2 py-1 rounded-full transition-colors " + cls}>{content}</button>);
  }
  return (<span className={"text-xs px-2 py-0.5 rounded-full whitespace-nowrap " + cls}>{content}</span>);
}

function RBadge(props) {
  return (
    <span className={"text-xs font-medium px-2 py-0.5 rounded-full " + (READINESS_COLORS[props.level] || "bg-gray-100 text-gray-700")}>
      {props.level}
    </span>
  );
}

function TabBtn(props) {
  return (
    <button
      onClick={props.onClick}
      className={"px-3.5 py-1.5 text-sm font-medium rounded-full transition-all whitespace-nowrap relative " + (props.active ? "bg-white text-indigo-700 shadow-sm ring-1 ring-gray-200" : "text-gray-500 hover:text-gray-800 hover:bg-white/60")}
    >
      {props.label}
      {props.alert && <span className="absolute top-0.5 right-0.5 w-2 h-2 bg-brass-500 rounded-full ring-2 ring-gray-100" />}
    </button>
  );
}

function Inp(props) {
  var label = props.label;
  var rest = Object.assign({}, props);
  delete rest.label;
  return (
    <div className="flex flex-col gap-1">
      {label && <label className="text-xs font-medium text-gray-600">{label}</label>}
      <input className="border border-gray-200 bg-white rounded-lg px-3 py-2 text-sm text-gray-800 placeholder:text-gray-400 transition-shadow focus:outline-none focus:border-indigo-300 focus:ring-4 focus:ring-indigo-100" {...rest} />
    </div>
  );
}

function Sel(props) {
  var label = props.label;
  var options = props.options;
  var rest = Object.assign({}, props);
  delete rest.label;
  delete rest.options;
  return (
    <div className="flex flex-col gap-1">
      {label && <label className="text-xs font-medium text-gray-600">{label}</label>}
      <select className="border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-800 transition-shadow focus:outline-none focus:border-indigo-300 focus:ring-4 focus:ring-indigo-100 bg-white" {...rest}>
        {options.map(function(o) { return <option key={o} value={o}>{o}</option>; })}
      </select>
    </div>
  );
}

function Btn(props) {
  var children = props.children;
  var variant = props.variant || "primary";
  var className = props.className || "";
  var rest = Object.assign({}, props);
  delete rest.children;
  delete rest.variant;
  delete rest.className;
  var styles = {
    primary: "bg-indigo-600 text-white shadow-sm hover:bg-indigo-700 active:bg-indigo-800",
    secondary: "bg-white text-gray-700 ring-1 ring-gray-200 hover:bg-gray-100",
    danger: "text-red-700 hover:bg-red-50",
    ghost: "text-gray-500 hover:text-gray-900 hover:bg-gray-100"
  };
  return (
    <button className={"px-4 py-2 text-sm font-medium rounded-full transition-colors disabled:opacity-40 " + styles[variant] + " " + className} {...rest}>
      {children}
    </button>
  );
}

function BirdPopup(props) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-30" onClick={props.onClose}>
      <div className="bg-white rounded-2xl p-6 shadow-2xl max-w-xs text-center relative" onClick={function(e){e.stopPropagation()}}>
        <div className="text-6xl mb-2">🐦</div>
        <div className="relative bg-indigo-50 border border-indigo-200 rounded-xl p-4 mb-4">
          <div className="absolute -top-2 left-1/2 -translate-x-1/2 w-4 h-4 bg-indigo-50 border-l border-t border-indigo-200 rotate-45" />
          <p className="text-sm font-medium text-indigo-800 relative z-10">{props.message}</p>
        </div>
        <Btn onClick={props.onClose}>Got it!</Btn>
      </div>
    </div>
  );
}

function TimerWidget(props) {
  var defaultMins = props.defaultMins;
  var mode = props.mode;
  var onComplete = props.onComplete;
  var [inputMins, setInputMins] = useState(defaultMins);
  var [secsLeft, setSecsLeft] = useState(null);
  var [running, setRunning] = useState(false);
  var intervalRef = useRef(null);

  useEffect(function() { setInputMins(defaultMins); }, [defaultMins]);

  function start() {
    var total = Math.max(1, parseInt(inputMins) || 1) * 60;
    setSecsLeft(total);
    setRunning(true);
  }

  function stop() {
    setRunning(false);
    setSecsLeft(null);
    if (intervalRef.current) clearInterval(intervalRef.current);
  }

  function togglePause() {
    setRunning(function(r) { return !r; });
  }

  useEffect(function() {
    if (running && secsLeft !== null) {
      intervalRef.current = setInterval(function() {
        setSecsLeft(function(s) {
          if (s <= 1) {
            clearInterval(intervalRef.current);
            setRunning(false);
            onComplete();
            return 0;
          }
          return s - 1;
        });
      }, 1000);
      return function() { clearInterval(intervalRef.current); };
    }
  }, [running]);

  var mm = secsLeft !== null ? String(Math.floor(secsLeft / 60)).padStart(2, "0") : "--";
  var ss = secsLeft !== null ? String(secsLeft % 60).padStart(2, "0") : "--";
  var pct = secsLeft !== null && inputMins ? Math.max(0, (1 - secsLeft / (inputMins * 60)) * 100) : 0;
  var barColor = pct > 80 ? "#ef4444" : pct > 50 ? "#f59e0b" : "#8a2f3a";

  return (
    <div className="bg-white border border-gray-200/70 rounded-2xl shadow-sm p-4 space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium text-gray-700">
          {mode === "excerpt" ? "⏱ Piece Timer" : "⏱ Session Timer"}
        </span>
        {secsLeft === null && (
          <div className="flex items-center gap-2">
            <input type="number" className="border border-gray-300 rounded px-2 py-1 text-sm w-16 text-center" value={inputMins} onChange={function(e){setInputMins(e.target.value)}} min={1} />
            <span className="text-xs text-gray-500">min</span>
          </div>
        )}
      </div>
      {secsLeft !== null && (
        <div className="w-full bg-gray-100 rounded-full h-2">
          <div className="h-2 rounded-full transition-all duration-1000" style={{width: pct + "%", backgroundColor: barColor}} />
        </div>
      )}
      <div className="flex items-center justify-between">
        <span className={"text-3xl font-mono font-bold " + (secsLeft !== null && secsLeft < 60 ? "text-red-600 animate-pulse" : "text-gray-800")}>
          {mm}:{ss}
        </span>
        <div className="flex gap-2">
          {secsLeft === null ? (
            <Btn onClick={start}>Start</Btn>
          ) : (
            <>
              <Btn variant="secondary" onClick={togglePause}>{running ? "Pause" : "Resume"}</Btn>
              <Btn variant="danger" onClick={stop}>Reset</Btn>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function ExcerptChip(props) {
  var e = props.excerpt;
  var onDelete = props.onDelete;
  var onUpdate = props.onUpdate;
  var showMeasuresOnly = props.showMeasuresOnly || false;
  var displayLabel = props.displayLabel || null;
  var [editing, setEditing] = useState(false);
  var [draft, setDraft] = useState(e.structured ? {piece: e.piece, movement: e.movement || "", measures: e.measures || ""} : {freeText: e.freeText || ""});

  function save() {
    if (e.structured) {
      if (!draft.piece.trim()) return;
      onUpdate({...e, piece: draft.piece.trim(), movement: draft.movement.trim(), measures: draft.measures.trim()});
    } else {
      if (!draft.freeText.trim()) return;
      onUpdate({...e, freeText: draft.freeText.trim()});
    }
    setEditing(false);
  }

  var label = displayLabel || (showMeasuresOnly
    ? (e.measures ? "mm. " + e.measures : "(full)")
    : excLabel(e));

  if (editing) {
    return (
      <div className="inline-flex items-center gap-1 bg-white border border-indigo-300 text-sm px-2 py-1 rounded-lg shadow-sm">
        {e.structured ? (
          showMeasuresOnly ? (
            <>
              <input className="border border-gray-200 rounded px-1.5 py-0.5 text-xs w-16 focus:outline-none focus:ring-1 focus:ring-indigo-300" value={draft.movement} onChange={function(ev){setDraft({...draft, movement: ev.target.value})}} placeholder="Mvt" onKeyDown={function(ev){if(ev.key==="Enter") save(); if(ev.key==="Escape") setEditing(false)}} autoFocus />
              <input className="border border-gray-200 rounded px-1.5 py-0.5 text-xs w-20 focus:outline-none focus:ring-1 focus:ring-indigo-300" value={draft.measures} onChange={function(ev){setDraft({...draft, measures: ev.target.value})}} placeholder="mm." onKeyDown={function(ev){if(ev.key==="Enter") save(); if(ev.key==="Escape") setEditing(false)}} />
            </>
          ) : (
            <>
              <input className="border border-gray-200 rounded px-1.5 py-0.5 text-xs w-36 focus:outline-none focus:ring-1 focus:ring-indigo-300" value={draft.piece} onChange={function(ev){setDraft({...draft, piece: ev.target.value})}} placeholder="Piece" onKeyDown={function(ev){if(ev.key==="Enter") save(); if(ev.key==="Escape") setEditing(false)}} autoFocus />
              <input className="border border-gray-200 rounded px-1.5 py-0.5 text-xs w-12 focus:outline-none focus:ring-1 focus:ring-indigo-300" value={draft.movement} onChange={function(ev){setDraft({...draft, movement: ev.target.value})}} placeholder="Mvt" onKeyDown={function(ev){if(ev.key==="Enter") save(); if(ev.key==="Escape") setEditing(false)}} />
              <input className="border border-gray-200 rounded px-1.5 py-0.5 text-xs w-16 focus:outline-none focus:ring-1 focus:ring-indigo-300" value={draft.measures} onChange={function(ev){setDraft({...draft, measures: ev.target.value})}} placeholder="mm." onKeyDown={function(ev){if(ev.key==="Enter") save(); if(ev.key==="Escape") setEditing(false)}} />
            </>
          )
        ) : (
          <input className="border border-gray-200 rounded px-1.5 py-0.5 text-xs w-48 focus:outline-none focus:ring-1 focus:ring-indigo-300" value={draft.freeText} onChange={function(ev){setDraft({...draft, freeText: ev.target.value})}} onKeyDown={function(ev){if(ev.key==="Enter") save(); if(ev.key==="Escape") setEditing(false)}} autoFocus />
        )}
        <button onClick={save} className="text-xs text-indigo-600 hover:text-indigo-800 font-medium px-1">✓</button>
        <button onClick={function(){setEditing(false)}} className="text-xs text-gray-400 hover:text-gray-600 px-1">✕</button>
      </div>
    );
  }

  return (
    <span className="inline-flex items-center gap-1 bg-gray-100 text-sm px-3 py-1 rounded-full group">
      <button onClick={function(){setEditing(true); setDraft(e.structured ? {piece: e.piece, movement: e.movement || "", measures: e.measures || ""} : {freeText: e.freeText || ""})}} className="hover:text-indigo-600 transition-colors" title="Click to edit">{label}</button>
      <button onClick={onDelete} className="text-gray-400 hover:text-red-500 ml-1">&times;</button>
    </span>
  );
}

function ExcerptInput(props) {
  var excerpts = props.excerpts;
  var onChange = props.onChange;
  var allAuditions = props.allAuditions || [];
  var currentAuditionId = props.currentAuditionId || "";
  var ptype = props.ptype || PERFORMANCE_TYPES.orchestral;
  var [mode, setMode] = useState("structured");
  var [draft, setDraft] = useState({freeText:"", piece:"", movement:"", measures:""});
  var [uploading, setUploading] = useState(false);
  var [err, setErr] = useState("");
  var [matchSuggestions, setMatchSuggestions] = useState([]);
  var [addingPassageTo, setAddingPassageTo] = useState(null);
  var [passageDraft, setPassageDraft] = useState({movement:"", measures:""});

  // Group excerpts by piece for display
  var grouped = useMemo(function() {
    var map = {};
    var order = [];
    excerpts.forEach(function(e) {
      if (!e.structured) {
        map[e.id] = {key: e.id, piece: "", isFree: true, entries: [e]};
        order.push(e.id);
        return;
      }
      var gKey = e.piece.toLowerCase().trim();
      if (!map[gKey]) {
        map[gKey] = {key: gKey, piece: e.piece, isFree: false, entries: []};
        order.push(gKey);
      }
      map[gKey].entries.push(e);
    });
    return order.map(function(k) { return map[k]; });
  }, [excerpts]);

  // Build all existing excerpts from other auditions
  var otherExcerpts = useMemo(function() {
    var results = [];
    allAuditions.forEach(function(a) {
      if (a.id === currentAuditionId) return;
      (a.excerpts || []).forEach(function(e) {
        results.push({...e, _orchestra: a.orchestra, _shortName: getShortName(a), _auditionId: a.id});
      });
    });
    return results;
  }, [allAuditions, currentAuditionId]);

  function checkForMatches(newExcerpts) {
    if (otherExcerpts.length === 0) return;
    var suggestions = [];
    newExcerpts.forEach(function(newEx) {
      var matches = findFuzzyMatches(newEx, otherExcerpts);
      if (matches.length > 0) {
        suggestions.push({newExcerpt: newEx, match: matches[0].excerpt, score: matches[0].score});
      }
    });
    if (suggestions.length > 0) setMatchSuggestions(suggestions);
  }

  function acceptMatch(suggestion) {
    // Replace the new excerpt's text with the existing one's text so they normalize the same
    var updated = excerpts.map(function(e) {
      if (e.id !== suggestion.newExcerpt.id) return e;
      if (suggestion.match.structured) {
        return {...e, structured: true, piece: suggestion.match.piece, movement: suggestion.match.movement || "", measures: e.measures || suggestion.match.measures || "", freeText: ""};
      } else {
        return {...e, structured: false, freeText: suggestion.match.freeText, piece: "", movement: "", measures: ""};
      }
    });
    onChange(updated);
    setMatchSuggestions(matchSuggestions.filter(function(s) { return s.newExcerpt.id !== suggestion.newExcerpt.id; }));
  }

  function dismissMatch(suggestionId) {
    setMatchSuggestions(matchSuggestions.filter(function(s) { return s.newExcerpt.id !== suggestionId; }));
  }

  function add() {
    if (mode === "free" && !draft.freeText.trim()) return;
    if (mode === "structured" && !draft.piece.trim()) return;
    var entry;
    if (mode === "free") {
      entry = {structured: false, freeText: draft.freeText.trim(), id: gid()};
    } else {
      entry = {structured: true, piece: draft.piece.trim(), movement: draft.movement.trim(), measures: draft.measures.trim(), id: gid()};
    }
    var newList = [...excerpts, entry];
    onChange(newList);
    checkForMatches([entry]);
    // Keep piece and movement for quick adding of another passage from same piece
    setDraft({freeText:"", piece: draft.piece, movement: draft.movement, measures:""});
  }

  function addPassage(group) {
    if (!passageDraft.movement.trim() && !passageDraft.measures.trim()) return;
    var entry = {structured: true, piece: group.piece, movement: passageDraft.movement.trim(), measures: passageDraft.measures.trim(), id: gid()};
    onChange([...excerpts, entry]);
    setPassageDraft({movement:"", measures:""});
    setAddingPassageTo(null);
  }

  async function handlePDF(e) {
    var file = e.target.files && e.target.files[0];
    if (!file) return;
    if (!API_KEY) {
      setErr("No API key configured. Add VITE_ANTHROPIC_API_KEY to your environment.");
      return;
    }
    setUploading(true);
    setErr("");
    try {
      var items = await extractPDF(file);
      var newItems = items.map(function(it) {
        return {id: gid(), structured: true, piece: it.piece || "", movement: it.movement || "", measures: it.measures || ""};
      });
      var newList = [...excerpts, ...newItems];
      onChange(newList);
      checkForMatches(newItems);
    } catch(ex) {
      console.error(ex);
      setErr("Could not extract from PDF. Try adding manually.");
    }
    setUploading(false);
    e.target.value = "";
  }

  return (
    <div className="space-y-3">
      <div className="flex gap-2 items-center flex-wrap">
        <span className="text-xs text-gray-500">Input:</span>
        <button onClick={function(){setMode("free")}} className={"text-xs px-2 py-1 rounded " + (mode === "free" ? "bg-indigo-100 text-indigo-700" : "text-gray-500")}>Free text</button>
        <button onClick={function(){setMode("structured")}} className={"text-xs px-2 py-1 rounded " + (mode === "structured" ? "bg-indigo-100 text-indigo-700" : "text-gray-500")}>Structured</button>
        <span className="text-xs text-gray-300">|</span>
        <label className={"text-xs px-3 py-1 rounded cursor-pointer " + (uploading ? "bg-gray-100 text-gray-400" : "bg-violet-100 text-violet-700 hover:bg-violet-200")}>
          {uploading ? "Extracting..." : "Upload PDF"}
          <input type="file" accept=".pdf" className="hidden" onChange={handlePDF} disabled={uploading} />
        </label>
      </div>
      {uploading && (
        <div className="flex items-center gap-2 text-sm text-violet-600">
          <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none"/>
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
          </svg>
          Reading PDF...
        </div>
      )}
      {err && <p className="text-xs text-red-500">{err}</p>}
      {matchSuggestions.length > 0 && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 space-y-2">
          <div className="flex items-center gap-2">
            <span className="text-sm">🔗</span>
            <span className="text-sm font-semibold text-emerald-800">Similar repertoire found on your other performances</span>
          </div>
          <p className="text-xs text-emerald-600">Use the same name so practice time counts for both.</p>
          {matchSuggestions.map(function(sug) {
            return (
              <div key={sug.newExcerpt.id} className="bg-white border border-emerald-200 rounded-lg p-3 space-y-2">
                <div className="flex items-start gap-2">
                  <div className="flex-1 min-w-0">
                    <div className="text-xs text-gray-500">This one:</div>
                    <div className="text-sm font-medium text-gray-800">{excLabel(sug.newExcerpt)}</div>
                  </div>
                  <div className="text-gray-300 self-center">→</div>
                  <div className="flex-1 min-w-0">
                    <div className="text-xs text-gray-500">On {sug.match._shortName || sug.match._orchestra}:</div>
                    <div className="text-sm font-medium text-emerald-700">{excLabel(sug.match)}</div>
                  </div>
                </div>
                <div className="flex gap-2 justify-end">
                  <button onClick={function(){dismissMatch(sug.newExcerpt.id)}} className="text-xs text-gray-400 hover:text-gray-600 px-2 py-1">Keep mine</button>
                  <button onClick={function(){acceptMatch(sug)}} className="text-xs bg-emerald-600 text-white px-3 py-1 rounded-lg hover:bg-emerald-700">Use this name</button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {mode === "free" ? (
        <div className="flex gap-2">
          <input className="flex-1 border border-gray-300 rounded-lg px-3 py-2 text-sm" placeholder={ptype.freePlaceholder} value={draft.freeText} onChange={function(e){setDraft({...draft, freeText: e.target.value})}} onKeyDown={function(e){if(e.key==="Enter") add()}} />
          <Btn onClick={add}>Add</Btn>
        </div>
      ) : (
        <div className="flex gap-2 flex-wrap items-end">
          <Inp label="Piece" placeholder={ptype.piecePlaceholder} value={draft.piece} onChange={function(e){setDraft({...draft, piece: e.target.value})}} />
          <Inp label="Movement" placeholder={ptype.movementPlaceholder} value={draft.movement} onChange={function(e){setDraft({...draft, movement: e.target.value})}} />
          {ptype.showMeasures && <Inp label="Measures" placeholder="1-20" value={draft.measures} onChange={function(e){setDraft({...draft, measures: e.target.value})}} />}
          <Btn onClick={add}>Add</Btn>
        </div>
      )}
      {excerpts.length > 0 && (
        <div>
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-gray-500">{excerpts.length} {ptype.repNoun}{excerpts.length !== 1 ? "s" : ""}</span>
            {excerpts.length > 3 && <button onClick={function(){onChange([])}} className="text-xs text-red-400 hover:text-red-600">Clear all</button>}
          </div>
          <div className="space-y-2">
            {grouped.map(function(g) {
              if (g.isFree) {
                var e = g.entries[0];
                return (
                  <ExcerptChip key={e.id} excerpt={e} onDelete={function(){onChange(excerpts.filter(function(x){return x.id !== e.id}))}} onUpdate={function(updated){onChange(excerpts.map(function(x){return x.id === e.id ? updated : x}))}} />
                );
              }
              return (
                <div key={g.key} className="bg-gray-50 rounded-lg px-3 py-2 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-gray-800">{g.piece}</span>
                    <button onClick={function(){setAddingPassageTo(addingPassageTo === g.key ? null : g.key); setPassageDraft({movement:"", measures:""})}} className="text-xs text-indigo-500 hover:text-indigo-700">+ {ptype.showMeasures ? "excerpt" : "movement"}</button>
                  </div>
                  <div className="space-y-1 pl-2">
                    {g.entries.map(function(e) {
                      var detail = "";
                      if (e.movement && e.measures) detail = e.movement + " — mm. " + e.measures;
                      else if (e.movement) detail = e.movement;
                      else if (e.measures) detail = "mm. " + e.measures;
                      else detail = "(full)";
                      return (
                        <div key={e.id} className="flex items-center gap-1.5">
                          <ExcerptChip excerpt={e} onDelete={function(){onChange(excerpts.filter(function(x){return x.id !== e.id}))}} onUpdate={function(updated){onChange(excerpts.map(function(x){return x.id === e.id ? updated : x}))}} showMeasuresOnly={true} displayLabel={detail} />
                        </div>
                      );
                    })}
                  </div>
                  {addingPassageTo === g.key && (
                    <div className="flex gap-2 items-end mt-1 pl-2">
                      <Inp label="Movement" value={passageDraft.movement} onChange={function(ev){setPassageDraft({...passageDraft, movement: ev.target.value})}} placeholder="IV" style={{width:80}} />
                      <Inp label="Measures" value={passageDraft.measures} onChange={function(ev){setPassageDraft({...passageDraft, measures: ev.target.value})}} placeholder="1-20" style={{width:100}} />
                      <button onClick={function(){addPassage(g)}} className="text-xs bg-indigo-600 text-white px-3 py-1.5 rounded-lg hover:bg-indigo-700 mb-0.5">Add</button>
                      <button onClick={function(){setAddingPassageTo(null); setPassageDraft({movement:"", measures:""})}} className="text-xs text-gray-400 hover:text-gray-600 mb-0.5">✕</button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

var OVERLAP_COLORS = [
  "bg-indigo-100 text-indigo-700 border-indigo-200",
  "bg-emerald-100 text-emerald-700 border-emerald-200",
  "bg-amber-100 text-amber-700 border-amber-200",
  "bg-rose-100 text-rose-700 border-rose-200",
  "bg-cyan-100 text-cyan-700 border-cyan-200",
  "bg-purple-100 text-purple-700 border-purple-200",
  "bg-orange-100 text-orange-700 border-orange-200",
];

function OverlapMap(props) {
  var auditions = props.auditions;

  var active = auditions.filter(isActive);
  if (active.length < 2) return null;

  // Assign stable colors to auditions
  var colorMap = {};
  active.forEach(function(a, i) { colorMap[a.id] = OVERLAP_COLORS[i % OVERLAP_COLORS.length]; });

  // Build a map of normKey → [{audition, excerpt}]
  var repMap = {};
  active.forEach(function(a) {
    (a.excerpts || []).forEach(function(e) {
      var key = normExcerpt(e);
      if (!repMap[key]) repMap[key] = {label: excLabel(e), auditions: []};
      var short = getShortName(a);
      if (!repMap[key].auditions.find(function(x){return x.id === a.id})) {
        repMap[key].auditions.push({id: a.id, short: short, color: colorMap[a.id]});
      }
    });
  });

  // Filter to only overlapping pieces (2+ auditions)
  var overlaps = Object.values(repMap).filter(function(r) { return r.auditions.length >= 2; });
  overlaps.sort(function(a, b) { return b.auditions.length - a.auditions.length; });

  // Also find unique pieces per audition
  var uniques = {};
  active.forEach(function(a) {
    uniques[a.id] = [];
    (a.excerpts || []).forEach(function(e) {
      var key = normExcerpt(e);
      if (repMap[key] && repMap[key].auditions.length === 1) {
        uniques[a.id].push(excLabel(e));
      }
    });
  });

  if (overlaps.length === 0) return null;

  return (
    <div className="bg-white border border-gray-200/70 rounded-2xl shadow-sm p-4 space-y-3 shadow-sm">
      <div className="flex items-center gap-2">
        <span className="text-base">🔗</span>
        <h3 className="text-sm font-semibold text-gray-800">
          Shared repertoire across performances
        </h3>
        <span className="text-xs text-gray-400">({overlaps.length} overlap{overlaps.length !== 1 ? "s" : ""})</span>
      </div>
      <div className="flex flex-wrap gap-2 mb-2">
        {active.map(function(a) {
          return (
            <span key={a.id} className={"text-xs px-2 py-1 rounded-full border font-medium " + colorMap[a.id]}>
              {getShortName(a)}
            </span>
          );
        })}
      </div>
      <div className="space-y-2">
        {overlaps.map(function(r, i) {
          var intensity = r.auditions.length >= 3 ? "border-l-4 border-l-amber-400 bg-amber-50" : "border-l-4 border-l-indigo-300 bg-gray-50";
          return (
            <div key={i} className={"rounded-lg px-3 py-2 " + intensity}>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-sm font-medium text-gray-800">{r.label}</span>
                <div className="flex gap-1">
                  {r.auditions.map(function(a) {
                    return (
                      <span key={a.id} className={"text-xs px-2 py-0.5 rounded-full border font-medium " + a.color}>
                        {a.short}
                      </span>
                    );
                  })}
                </div>
              </div>
              {r.auditions.length >= 3 && (
                <p className="text-xs text-amber-600 mt-1 font-medium">⭐ High priority: on {r.auditions.length} programs</p>
              )}
            </div>
          );
        })}
      </div>
      {(function() {
        var hasUniques = active.some(function(a) { return uniques[a.id] && uniques[a.id].length > 0; });
        if (!hasUniques) return null;
        return (
          <div className="border-t border-gray-100 pt-3 space-y-2">
            <p className="text-xs text-gray-500 font-medium">Only on one program:</p>
            {active.map(function(a) {
              if (!uniques[a.id] || uniques[a.id].length === 0) return null;
              return (
                <div key={a.id} className="flex items-start gap-2">
                  <span className={"text-xs px-2 py-0.5 rounded-full border font-medium shrink-0 " + colorMap[a.id]}>{getShortName(a)}</span>
                  <span className="text-xs text-gray-500">{uniques[a.id].join(", ")}</span>
                </div>
              );
            })}
          </div>
        );
      })()}
    </div>
  );
}

function newPerformance(typeId) {
  var t = normalizeTypeId(typeId || "orchestral");
  return {id: gid(), type: t, customLabel: "", orchestra: "", shortName: "", date: "", location: "", status: "Preparing", round: "", notes: "", excerpts: [], details: {}, checklist: defaultChecklist(t)};
}

function TypePicker(props) {
  var value = props.value;
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
      {TYPE_ORDER.map(function(id) {
        var t = PERFORMANCE_TYPES[id];
        var on = value === id;
        return (
          <button key={id} type="button" onClick={function(){props.onChange(id)}} className={"flex items-center gap-2 text-left px-3 py-2 rounded-xl text-sm transition-colors " + (on ? t.chipOn + " font-medium shadow-sm" : "bg-white text-gray-700 ring-1 ring-inset ring-gray-200 hover:bg-gray-50")}>
            <span aria-hidden="true" className="text-base">{t.icon}</span>
            <span className="leading-tight">{t.label}</span>
          </button>
        );
      })}
    </div>
  );
}

function ChecklistEditor(props) {
  var items = props.items || [];
  var onChange = props.onChange;
  var [draft, setDraft] = useState("");
  function add() {
    if (!draft.trim()) return;
    onChange(items.concat([{id: gid(), label: draft.trim(), done: false}]));
    setDraft("");
  }
  return (
    <div className="space-y-1.5">
      {items.map(function(c) {
        return (
          <div key={c.id} className="flex items-center gap-2 bg-gray-50 rounded-lg px-3 py-1.5 group">
            <input type="checkbox" checked={!!c.done} onChange={function(){onChange(items.map(function(x){return x.id === c.id ? {...x, done: !x.done} : x}))}} className="rounded border-gray-300 accent-indigo-600" />
            <span className={"flex-1 text-sm " + (c.done ? "line-through text-gray-400" : "text-gray-700")}>{c.label}</span>
            <button type="button" onClick={function(){onChange(items.filter(function(x){return x.id !== c.id}))}} className="text-gray-300 hover:text-red-500 text-sm" aria-label={"Remove " + c.label}>&times;</button>
          </div>
        );
      })}
      <div className="flex gap-2">
        <input className="flex-1 border border-gray-200 bg-white rounded-lg px-3 py-1.5 text-sm placeholder:text-gray-400 focus:outline-none focus:border-indigo-300 focus:ring-4 focus:ring-indigo-100" value={draft} onChange={function(e){setDraft(e.target.value)}} onKeyDown={function(e){if(e.key === "Enter"){e.preventDefault(); add();}}} placeholder="Add a prep task..." />
        <Btn variant="secondary" type="button" onClick={add} disabled={!draft.trim()}>Add</Btn>
      </div>
    </div>
  );
}

function PerformanceForm(props) {
  var initial = props.initial;
  var onSave = props.onSave;
  var onCancel = props.onCancel;
  var allAuditions = props.allAuditions || [];
  var customLabels = props.customLabels || [];
  var settings = props.settings || {};
  var [f, setF] = useState(initial ? {...initial, details: {...(initial.details || {})}, checklist: initial.checklist || []} : newPerformance(props.defaultType));
  var [autoShort, setAutoShort] = useState(!initial || !initial.shortName);
  var [checklistTouched, setChecklistTouched] = useState(!!initial);
  var [seedMilestones, setSeedMilestones] = useState(!initial);

  var t = getType(f);

  function s(k, v) {
    setF(function(prev) {
      var next = {...prev, [k]: v};
      if (k === "orchestra" && autoShort) next.shortName = autoAbbrev(v);
      return next;
    });
  }

  function setType(id) {
    setF(function(prev) {
      var next = {...prev, type: id};
      if (!checklistTouched) next.checklist = defaultChecklist(id);
      return next;
    });
  }

  function setDetail(k, v) {
    setF(function(prev) { return {...prev, details: {...(prev.details || {}), [k]: v}}; });
  }

  function setShort(v) {
    setAutoShort(false);
    setF(function(prev) { return {...prev, shortName: v}; });
  }

  var template = milestoneTemplate(t.id, settings);
  var seedable = template.filter(function(m) { return f.date && daysUntil(f.date) - m.daysOut >= 0; });
  var canSave = f.orchestra.trim() && (t.id !== "other" || (f.customLabel || "").trim());

  return (
    <div className="bg-white border border-gray-200/70 rounded-2xl shadow-sm p-5 space-y-5">
      <h3 className="font-serif text-lg font-semibold text-gray-900">{initial ? "Edit " + typeNoun(f) : "New performance"}</h3>
      <div className="space-y-2">
        <label className="text-xs font-medium text-gray-600 block">What are you preparing for?</label>
        <TypePicker value={t.id} onChange={setType} />
        {t.id === "other" && (
          <div className="pt-1">
            <Inp label="Name this kind of performance" list="prova-custom-types" value={f.customLabel || ""} onChange={function(e){s("customLabel", e.target.value)}} placeholder="Chamber festival, church service, masterclass..." />
            <datalist id="prova-custom-types">
              {customLabels.map(function(l) { return <option key={l} value={l} />; })}
            </datalist>
          </div>
        )}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Inp label={t.hostLabel} value={f.orchestra} onChange={function(e){s("orchestra",e.target.value)}} placeholder={t.hostPlaceholder} />
        <Inp label="Short name" value={f.shortName} onChange={function(e){setShort(e.target.value)}} placeholder={t.shortPlaceholder} />
        <Inp label="Date" type="date" value={f.date} onChange={function(e){s("date",e.target.value)}} />
        <Inp label="Location" value={f.location} onChange={function(e){s("location",e.target.value)}} placeholder={t.locationPlaceholder} />
        <div>
          <Inp label={t.roundLabel} list={"prova-rounds-" + t.id} value={f.round} onChange={function(e){s("round",e.target.value)}} placeholder={t.rounds.length ? t.rounds.slice(0, 3).join(" / ") : "Optional"} />
          <datalist id={"prova-rounds-" + t.id}>
            {t.rounds.map(function(r) { return <option key={r} value={r} />; })}
          </datalist>
        </div>
        <Sel label="Status" value={f.status} onChange={function(e){s("status",e.target.value)}} options={statusOptions(f)} />
      </div>
      {t.details.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-500">{t.short} details</h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {t.details.map(function(d) {
              return (<Inp key={d.key} label={d.label} type={d.type === "date" ? "date" : "text"} value={(f.details || {})[d.key] || ""} onChange={function(e){setDetail(d.key, e.target.value)}} placeholder={d.placeholder || ""} />);
            })}
          </div>
        </div>
      )}
      <div>
        <label className="text-xs font-medium text-gray-600 block mb-1">Notes</label>
        <textarea className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-indigo-300 focus:ring-4 focus:ring-indigo-100" rows={2} value={f.notes} onChange={function(e){s("notes",e.target.value)}} placeholder="Feedback, thoughts..." />
      </div>
      <div>
        <label className="text-xs font-medium text-gray-600 block mb-2">{t.repLabel}</label>
        <ExcerptInput excerpts={f.excerpts} onChange={function(ex){s("excerpts",ex)}} allAuditions={allAuditions} currentAuditionId={f.id} ptype={t} />
      </div>
      <div className="space-y-2">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Prep checklist</h4>
        <ChecklistEditor items={f.checklist} onChange={function(items){setChecklistTouched(true); s("checklist", items);}} />
        {f.checklist.length === 0 && (
          <button type="button" onClick={function(){s("checklist", defaultChecklist(t.id))}} className="text-xs text-indigo-600 hover:text-indigo-800 font-medium">Start from the suggested {t.short.toLowerCase()} checklist</button>
        )}
      </div>
      {!initial && (
        <label className={"flex items-start gap-2 text-sm rounded-xl px-3 py-2 " + (seedable.length ? "bg-brass-100/60 text-gray-700" : "bg-gray-50 text-gray-400")}>
          <input type="checkbox" className="mt-0.5 accent-indigo-600" checked={seedMilestones && seedable.length > 0} disabled={!seedable.length} onChange={function(e){setSeedMilestones(e.target.checked)}} />
          <span>
            {seedable.length
              ? "Add " + seedable.length + " suggested milestone" + (seedable.length !== 1 ? "s" : "") + " for this " + typeNoun(f) + " (" + seedable.map(function(m){return m.label}).slice(0, 2).join("; ") + (seedable.length > 2 ? "…" : "") + ")"
              : "Set a date to get suggested milestones for this " + typeNoun(f) + "."}
          </span>
        </label>
      )}
      <div className="flex gap-2 justify-end">
        <Btn variant="secondary" onClick={onCancel}>Cancel</Btn>
        <Btn onClick={function(){onSave(f, {seedMilestones: !initial && seedMilestones && seedable.length > 0})}} disabled={!canSave}>Save</Btn>
      </div>
    </div>
  );
}

// Milestones are dated entries in settings.milestonesList; these build them
// from a type's template (days before the performance date).
function milestonesFromTemplate(perf, settings) {
  if (!perf.date) return [];
  return milestoneTemplate(perf.type, settings).map(function(m) {
    var dt = new Date(perf.date + "T12:00:00");
    dt.setDate(dt.getDate() - m.daysOut);
    return {id: gid(), label: m.label, date: localDateStr(dt), auditionIds: [perf.id], completed: false, note: "", fromTemplate: true};
  }).filter(function(m) { return daysUntil(m.date) >= 0; });
}

function RunThroughPanel(props) {
  var auditions = props.auditions;
  var milestones = props.milestones || [];
  var onSwitchTab = props.onSwitchTab;
  var upcoming = milestones.filter(function(m) {
    if (m.completed) return false;
    var d = daysUntil(m.date);
    return d <= 7;
  }).sort(function(a, b) { return a.date < b.date ? -1 : 1; });
  if (!upcoming.length) return null;

  return (
    <div className="bg-white border border-gray-200/70 rounded-2xl shadow-sm p-4 space-y-2">
      <div className="flex items-center justify-between">
        <h4 className="text-sm font-semibold text-gray-800">🎯 Milestones this week</h4>
        {onSwitchTab && (
          <button onClick={function(){onSwitchTab("milestones")}} className="text-xs text-indigo-500 hover:text-indigo-700 font-medium">View all →</button>
        )}
      </div>
      <div className="space-y-1">
        {upcoming.slice(0, 5).map(function(m) {
          var d = daysUntil(m.date);
          var tagged = (m.auditionIds || []).map(function(id){return auditions.find(function(a){return a.id === id})}).filter(Boolean);
          return (
            <div key={m.id} className="flex items-center gap-2 text-sm flex-wrap">
              <span className={"text-xs font-semibold w-16 shrink-0 " + (d < 0 ? "text-red-600" : d <= 1 ? "text-amber-600" : "text-gray-500")}>{d < 0 ? "Overdue" : d === 0 ? "Today" : d === 1 ? "Tomorrow" : "In " + d + "d"}</span>
              <span className="text-gray-800">{m.label}</span>
              {tagged.map(function(a){return <PerfTag key={a.id} perf={a} />;})}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function MilestonesTab(props) {
  var auditions = props.auditions;
  var milestones = props.milestones || [];
  var onSaveMilestones = props.onSaveMilestones;
  var [showCompleted, setShowCompleted] = useState(false);
  var [adding, setAdding] = useState(false);
  var [draft, setDraft] = useState({label:"", date:"", auditionIds:[], note:""});
  var [editingId, setEditingId] = useState(null);

  var activeAuditions = auditions.filter(isActive);
  var settings = props.settings || {};

  // Performances with a date whose suggested milestones haven't been added yet
  var suggestions = activeAuditions.map(function(a) {
    var existing = milestones.filter(function(m) { return (m.auditionIds || []).indexOf(a.id) >= 0; }).map(function(m) { return m.label; });
    var items = milestonesFromTemplate(a, settings).filter(function(m) { return existing.indexOf(m.label) < 0; });
    return {perf: a, items: items};
  }).filter(function(x) { return x.items.length > 0; });

  function addSuggested(sug) {
    onSaveMilestones(milestones.concat(sug.items));
  }

  function addMilestone() {
    if (!draft.label.trim() || !draft.date) return;
    var newM = {id: gid(), label: draft.label.trim(), date: draft.date, auditionIds: draft.auditionIds, completed: false, note: draft.note || ""};
    onSaveMilestones([...milestones, newM]);
    setDraft({label:"", date:"", auditionIds:[], note:""});
    setAdding(false);
  }

  function toggleComplete(id) {
    onSaveMilestones(milestones.map(function(m) { return m.id === id ? {...m, completed: !m.completed} : m; }));
  }

  function deleteMilestone(id) {
    onSaveMilestones(milestones.filter(function(m) { return m.id !== id; }));
  }

  function saveEdit(id, fields) {
    onSaveMilestones(milestones.map(function(m) { return m.id === id ? {...m, ...fields} : m; }));
    setEditingId(null);
  }

  function toggleAuditionTag(audId) {
    var current = draft.auditionIds;
    if (current.indexOf(audId) >= 0) {
      setDraft({...draft, auditionIds: current.filter(function(x){return x !== audId})});
    } else {
      setDraft({...draft, auditionIds: [...current, audId]});
    }
  }

  var sorted = milestones.slice().sort(function(a, b) {
    if (a.completed !== b.completed) return a.completed ? 1 : -1;
    return new Date(a.date) - new Date(b.date);
  });

  var active = sorted.filter(function(m) { return !m.completed; });
  var done = sorted.filter(function(m) { return m.completed; });

  var overdue = active.filter(function(m) { return daysUntil(m.date) < 0; });
  var thisWeek = active.filter(function(m) { var d = daysUntil(m.date); return d >= 0 && d <= 7; });
  var later = active.filter(function(m) { return daysUntil(m.date) > 7; });

  function MilestoneCard(cardProps) {
    var m = cardProps.m;
    var [noteOpen, setNoteOpen] = useState(false);
    var [noteDraft, setNoteDraft] = useState(m.note || "");
    var [editMode, setEditMode] = useState(false);
    var [eDraft, setEDraft] = useState({label: m.label, date: m.date, auditionIds: m.auditionIds || []});

    function saveEdits() {
      saveEdit(m.id, {label: eDraft.label.trim(), date: eDraft.date, auditionIds: eDraft.auditionIds});
      setEditMode(false);
    }

    function toggleEditAud(audId) {
      var c = eDraft.auditionIds;
      if (c.indexOf(audId) >= 0) {
        setEDraft({...eDraft, auditionIds: c.filter(function(x){return x !== audId})});
      } else {
        setEDraft({...eDraft, auditionIds: [...c, audId]});
      }
    }

    var d = daysUntil(m.date);
    var urgency = m.completed ? "border-l-gray-300" : d < 0 ? "border-l-red-500" : d <= 3 ? "border-l-amber-400" : d <= 7 ? "border-l-yellow-400" : "border-l-indigo-400";

    var taggedAuds = (m.auditionIds || []).map(function(aid) {
      return auditions.find(function(a) { return a.id === aid; });
    }).filter(Boolean);

    if (editMode) {
      return (
        <div className="bg-white border border-indigo-200 border-l-4 border-l-indigo-400 rounded-lg p-3 space-y-3">
          <Inp label="Description" value={eDraft.label} onChange={function(e){setEDraft({...eDraft, label: e.target.value})}} />
          <Inp label="Date" type="date" value={eDraft.date} onChange={function(e){setEDraft({...eDraft, date: e.target.value})}} />
          <div>
            <label className="text-xs font-medium text-gray-600 block mb-1">For which performances?</label>
            <div className="flex flex-wrap gap-1.5">
              {auditions.filter(isActive).map(function(a) {
                var selected = eDraft.auditionIds.indexOf(a.id) >= 0;
                return (
                  <PerfTag key={a.id} perf={a} selected={selected} onClick={function(){toggleEditAud(a.id)}} />
                );
              })}
            </div>
          </div>
          <div className="flex gap-2 justify-end">
            <button onClick={function(){setEditMode(false)}} className="text-xs text-gray-400 hover:text-gray-600 px-2 py-1">Cancel</button>
            <Btn onClick={saveEdits}>Save</Btn>
          </div>
        </div>
      );
    }

    return (
      <div className={"bg-white border border-gray-200 border-l-4 rounded-lg p-3 space-y-2 " + urgency + (m.completed ? " opacity-60" : "")}>
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <input type="checkbox" checked={m.completed} onChange={function(){toggleComplete(m.id)}} className="rounded border-gray-300 text-indigo-600 mt-0.5" />
            <div className="flex-1 min-w-0">
              <span className={"text-sm font-medium " + (m.completed ? "line-through text-gray-400" : "text-gray-900")}>{m.label}</span>
              <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                <span className={"text-xs " + (d < 0 && !m.completed ? "text-red-600 font-bold" : d <= 3 && !m.completed ? "text-amber-600 font-medium" : "text-gray-400")}>{fmtDate(m.date)}{!m.completed && d !== Infinity ? (d < 0 ? " (overdue)" : d === 0 ? " (today)" : d === 1 ? " (tomorrow)" : " (" + d + "d)") : ""}</span>
                {taggedAuds.map(function(a) {
                  return (
                    <PerfTag key={a.id} perf={a} />
                  );
                })}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button onClick={function(){setEditMode(true); setEDraft({label: m.label, date: m.date, auditionIds: m.auditionIds || []})}} className="text-gray-300 hover:text-indigo-500 text-xs" title="Edit">✎</button>
            <button onClick={function(){setNoteOpen(!noteOpen)}} className={"text-xs " + (m.note ? "text-amber-500" : "text-gray-300 hover:text-gray-500")} title="Notes">{m.note ? "📝" : "＋"}</button>
            <button onClick={function(){deleteMilestone(m.id)}} className="text-gray-300 hover:text-red-500 text-xs" title="Delete">✕</button>
          </div>
        </div>
        {noteOpen && (
          <div className="pl-6 space-y-2">
            <textarea className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300" rows={2} value={noteDraft} onChange={function(e){setNoteDraft(e.target.value)}} placeholder="Notes, reflections..." />
            <div className="flex gap-2 justify-end">
              <button onClick={function(){setNoteOpen(false)}} className="text-xs text-gray-400 hover:text-gray-600">Cancel</button>
              <button onClick={function(){saveEdit(m.id, {note: noteDraft}); setNoteOpen(false)}} className="text-xs bg-indigo-600 text-white px-3 py-1 rounded-lg hover:bg-indigo-700">Save Note</button>
            </div>
          </div>
        )}
      </div>
    );
  }

  function Section(secProps) {
    var title = secProps.title;
    var color = secProps.color;
    var items = secProps.items;
    if (items.length === 0) return null;
    return (
      <div className="space-y-2">
        <h4 className={"text-sm font-semibold " + color}>{title}</h4>
        {items.map(function(m) { return <MilestoneCard key={m.id} m={m} />; })}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold text-gray-900">🎯 Milestones</h2>
        <Btn onClick={function(){setAdding(!adding)}}>{adding ? "Cancel" : "+ Add Milestone"}</Btn>
      </div>
      {adding && (
        <div className="bg-white border border-gray-200/70 rounded-2xl shadow-sm p-4 space-y-3 shadow-sm">
          <Inp label="What" value={draft.label} onChange={function(e){setDraft({...draft, label: e.target.value})}} placeholder="Mock jury for studio-mates" />
          <Inp label="Date" type="date" value={draft.date} onChange={function(e){setDraft({...draft, date: e.target.value})}} />
          <div>
            <label className="text-xs font-medium text-gray-600 block mb-1">For which performances? (optional)</label>
            <div className="flex flex-wrap gap-1.5">
              {activeAuditions.map(function(a) {
                var selected = draft.auditionIds.indexOf(a.id) >= 0;
                return (
                  <PerfTag key={a.id} perf={a} selected={selected} onClick={function(){toggleAuditionTag(a.id)}} />
                );
              })}
              {activeAuditions.length === 0 && <span className="text-xs text-gray-400">Nothing upcoming to tag</span>}
            </div>
          </div>
          <div>
            <label className="text-xs font-medium text-gray-600 block mb-1">Notes (optional)</label>
            <textarea className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300" rows={2} value={draft.note} onChange={function(e){setDraft({...draft, note: e.target.value})}} placeholder="Details, reminders..." />
          </div>
          <div className="flex justify-end">
            <Btn onClick={addMilestone} disabled={!draft.label.trim() || !draft.date}>Add Milestone</Btn>
          </div>
        </div>
      )}
      {suggestions.length > 0 && (
        <div className="bg-brass-100/50 border border-brass-300/60 rounded-2xl p-4 space-y-3">
          <div>
            <h4 className="text-sm font-semibold text-gray-800">Suggested for what you're preparing</h4>
            <p className="text-xs text-gray-500">Each kind of performance has its own run-up. Change the templates in Settings.</p>
          </div>
          {suggestions.map(function(sug) {
            return (
              <div key={sug.perf.id} className="bg-white rounded-xl border border-gray-200/70 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <TypeChip perf={sug.perf} short />
                    <span className="text-sm font-medium text-gray-800">{sug.perf.orchestra}</span>
                    <span className="text-xs text-gray-400">{fmtDate(sug.perf.date)}</span>
                  </div>
                  <Btn className="text-xs !px-3 !py-1.5" onClick={function(){addSuggested(sug)}}>Add {sug.items.length}</Btn>
                </div>
                <ul className="text-xs text-gray-600 space-y-0.5">
                  {sug.items.map(function(m) { return <li key={m.id}><span className="text-gray-400">{fmtDate(m.date)}</span> · {m.label}</li>; })}
                </ul>
              </div>
            );
          })}
        </div>
      )}
      {milestones.length === 0 && !adding && suggestions.length === 0 && (
        <p className="text-sm text-gray-400 text-center py-8">No milestones yet. Add one to start planning.</p>
      )}
      <Section title="🔴 Overdue" color="text-red-600" items={overdue} />
      <Section title="🟡 This Week" color="text-amber-600" items={thisWeek} />
      <Section title="🟢 Coming Up" color="text-gray-600" items={later} />
      {done.length > 0 && (
        <div className="pt-2">
          <button onClick={function(){setShowCompleted(!showCompleted)}} className="flex items-center gap-2 text-sm text-gray-400 hover:text-gray-600 transition-colors w-full">
            <div className="flex-1 border-t border-gray-200" />
            <span className="shrink-0">{showCompleted ? "Hide" : "Show"} completed ({done.length})</span>
            <span className={"transition-transform " + (showCompleted ? "rotate-180" : "")}>▼</span>
            <div className="flex-1 border-t border-gray-200" />
          </button>
          {showCompleted && (
            <div className="space-y-2 mt-3">
              {done.map(function(m) { return <MilestoneCard key={m.id} m={m} />; })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function SettingsPanel(props) {
  var settings = props.settings;
  var onUpdate = props.onUpdate;
  var userId = props.userId;
  var [et, setEt] = useState(settings.excerptTimerMins);
  var [st, setSt] = useState(settings.sessionTimerMins);
  var [tplType, setTplType] = useState("orchestral");
  var [templates, setTemplates] = useState(function() {
    var o = {};
    TYPE_ORDER.forEach(function(id) { o[id] = milestoneTemplate(id, settings).map(function(m){return {daysOut: m.daysOut, label: m.label}}); });
    return o;
  });
  var miles = templates[tplType];
  function setMiles(list) { setTemplates(function(prev) { return {...prev, [tplType]: list}; }); }
  var [saved, setSaved] = useState(false);
  var [newM, setNewM] = useState({daysOut:"", label:""});
  var [pushEnabled, setPushEnabled] = useState(false);
  var [pushLoading, setPushLoading] = useState(false);
  var [pushSupported, setPushSupported] = useState(true);

  useEffect(function() {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !VAPID_PUBLIC_KEY) {
      setPushSupported(false);
      return;
    }
    getPushSubscription().then(function(sub) {
      setPushEnabled(!!sub);
    });
  }, []);

  async function togglePush() {
    setPushLoading(true);
    try {
      if (pushEnabled) {
        await unsubscribeFromPush(userId);
        setPushEnabled(false);
      } else {
        var perm = await Notification.requestPermission();
        if (perm === "granted") {
          var sub = await subscribeToPush(userId);
          setPushEnabled(!!sub);
        }
      }
    } catch (err) {
      console.error("Push toggle error:", err);
    }
    setPushLoading(false);
  }

  function save() {
    onUpdate({...settings, excerptTimerMins: parseInt(et) || 20, sessionTimerMins: parseInt(st) || 120, milestoneTemplates: templates});
    setSaved(true);
    setTimeout(function() { setSaved(false); }, 2000);
  }

  function addMilestone() {
    if (!newM.daysOut || !newM.label) return;
    var updated = [...miles, {daysOut: parseInt(newM.daysOut), label: newM.label}];
    updated.sort(function(a,b) { return b.daysOut - a.daysOut; });
    setMiles(updated);
    setNewM({daysOut:"", label:""});
  }

  function removeMilestone(idx) {
    setMiles(miles.filter(function(_, j) { return j !== idx; }));
  }

  function resetDefaults() {
    setEt(DEFAULT_SETTINGS.excerptTimerMins);
    setSt(DEFAULT_SETTINGS.sessionTimerMins);
    var o = {};
    TYPE_ORDER.forEach(function(id) { o[id] = PERFORMANCE_TYPES[id].milestones.map(function(m){return {daysOut: m.daysOut, label: m.label}}); });
    setTemplates(o);
  }

  return (
    <div className="space-y-5">
      <div className="bg-white border border-gray-200/70 rounded-2xl shadow-sm p-5 space-y-4">
        <h3 className="font-semibold text-gray-800">Timer Defaults</h3>
        <div className="grid grid-cols-2 gap-4">
          <Inp label="Piece / excerpt timer (minutes)" type="number" value={et} onChange={function(e){setEt(e.target.value)}} min={1} />
          <Inp label="Session timer (minutes)" type="number" value={st} onChange={function(e){setSt(e.target.value)}} min={1} />
        </div>
      </div>
      <div className="bg-white border border-gray-200/70 rounded-2xl shadow-sm p-5 space-y-4">
        <h3 className="font-semibold text-gray-800">Milestone templates</h3>
        <p className="text-xs text-gray-500">The run-up Prova suggests for each kind of performance: play-throughs, mock rounds, hearings, dress rehearsals.</p>
        <div className="flex flex-wrap gap-1.5">
          {TYPE_ORDER.map(function(id) {
            var t = PERFORMANCE_TYPES[id];
            return (<button key={id} type="button" onClick={function(){setTplType(id)}} className={"text-xs px-2.5 py-1 rounded-full transition-colors " + (tplType === id ? t.chipOn : "bg-gray-50 text-gray-500 ring-1 ring-inset ring-gray-200 hover:bg-gray-100")}><span aria-hidden="true">{t.icon}</span> {t.short}</button>);
          })}
        </div>
        <div className="space-y-2">
          {miles.map(function(m, i) {
            return (
              <div key={i} className="flex items-center gap-2 text-sm bg-gray-50 rounded-lg px-3 py-2">
                <span className="font-medium text-indigo-600 w-12 shrink-0">{m.daysOut}d</span>
                <span className="flex-1">{m.label}</span>
                <button onClick={function(){removeMilestone(i)}} className="text-gray-300 hover:text-red-500">&times;</button>
              </div>
            );
          })}
        </div>
        <div className="flex gap-2 flex-wrap items-end border-t border-gray-100 pt-3">
          <Inp label="Days before" type="number" value={newM.daysOut} onChange={function(e){setNewM({...newM, daysOut: e.target.value})}} placeholder="14" style={{width:80}} />
          <Inp label="Description" value={newM.label} onChange={function(e){setNewM({...newM, label: e.target.value})}} placeholder="Play for a friend" />
          <Btn onClick={addMilestone} disabled={!newM.daysOut || !newM.label}>Add</Btn>
        </div>
      </div>
      <div className="bg-white border border-gray-200/70 rounded-2xl shadow-sm p-5 space-y-4">
        <h3 className="font-semibold text-gray-800">🔔 Notifications</h3>
        <p className="text-xs text-gray-500">Get phone notifications for upcoming performances and milestones.</p>
        {!pushSupported ? (
          <div className="text-sm text-gray-400">
            <p>Push notifications aren't available in this browser.</p>
            <p className="text-xs mt-1">On iPhone: tap Share → "Add to Home Screen" first, then enable notifications here.</p>
          </div>
        ) : (
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-gray-700">{pushEnabled ? "Notifications on" : "Notifications off"}</p>
              <p className="text-xs text-gray-400">{pushEnabled ? "You'll get daily reminders for milestones and performances" : "Enable to get reminders on your phone"}</p>
            </div>
            <button
              onClick={togglePush}
              disabled={pushLoading}
              className={"relative inline-flex h-7 w-12 items-center rounded-full transition-colors " + (pushEnabled ? "bg-indigo-600" : "bg-gray-300")}
            >
              <span className={"inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform " + (pushEnabled ? "translate-x-6" : "translate-x-1")} />
            </button>
          </div>
        )}
      </div>
      <div className="flex gap-2">
        <Btn onClick={save}>Save Settings</Btn>
        <Btn variant="secondary" onClick={resetDefaults}>Reset to Defaults</Btn>
        {saved && <span className="text-sm text-green-600 font-medium self-center">Saved!</span>}
      </div>
    </div>
  );
}

// One upcoming performance at a glance: countdown, how ready the repertoire
// is, type-specific deadlines, and its prep checklist.
function PrepCard(props) {
  var a = props.perf;
  var readiness = props.readiness || {};
  var onSave = props.onSave;
  var t = getType(a);
  var d = daysUntil(a.date);
  var [open, setOpen] = useState(false);
  var ex = a.excerpts || [];
  var readyPct = ex.length ? Math.round(ex.reduce(function(sum, e) { return sum + (RVAL[readiness[normExcerpt(e)] || "Not Started"] || 0); }, 0) / (ex.length * 4) * 100) : 0;
  var list = a.checklist || [];
  var doneCount = list.filter(function(c) { return c.done; }).length;
  var deadlines = detailDeadlines(a).filter(function(x) { return daysUntil(x.date) >= 0; }).sort(function(x, y) { return x.date < y.date ? -1 : 1; });
  var textDetails = t.details.filter(function(f) { return f.type !== "date" && (a.details || {})[f.key]; });

  function toggle(id) {
    onSave({...a, checklist: list.map(function(c) { return c.id === id ? {...c, done: !c.done} : c; })}, {quiet: true});
  }

  return (
    <div className="bg-white border border-gray-200/70 rounded-2xl shadow-sm p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <TypeChip perf={a} short />
            {a.round && <span className="text-xs text-gray-400">{a.round}</span>}
          </div>
          <h3 className="font-serif font-semibold text-gray-900 mt-1">{a.orchestra}</h3>
          <p className="text-xs text-gray-500">{a.date ? fmtDate(a.date) : "No date yet"}{a.location ? " · " + a.location : ""}</p>
        </div>
        <div className="text-right shrink-0">
          {a.date && d >= 0 ? (
            <><div className={"font-serif text-2xl font-semibold leading-none " + (d <= 7 ? "text-red-700" : "text-gray-900")}>{d === 0 ? "Today" : d}</div>{d > 0 && <div className="text-xs text-gray-400">day{d !== 1 ? "s" : ""} to go</div>}</>
          ) : (<Badge perf={a} />)}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <div className="flex justify-between text-xs text-gray-500 mb-1"><span>{t.repLabel} readiness</span><span>{ex.length ? readyPct + "%" : "no rep yet"}</span></div>
          <div className="bg-gray-100 rounded-full h-1.5"><div className="bg-indigo-500 h-1.5 rounded-full transition-all" style={{width: readyPct + "%"}} /></div>
        </div>
        <div>
          <div className="flex justify-between text-xs text-gray-500 mb-1"><span>Prep checklist</span><span>{list.length ? doneCount + " of " + list.length : "none"}</span></div>
          <div className="bg-gray-100 rounded-full h-1.5"><div className="bg-brass-500 h-1.5 rounded-full transition-all" style={{width: (list.length ? Math.round(doneCount / list.length * 100) : 0) + "%"}} /></div>
        </div>
      </div>
      {deadlines.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {deadlines.map(function(x) {
            var dd = daysUntil(x.date);
            return (<span key={x.key} className={"text-xs px-2 py-0.5 rounded-full " + (dd <= 7 ? "bg-red-50 text-red-700 ring-1 ring-inset ring-red-200" : "bg-gray-50 text-gray-600 ring-1 ring-inset ring-gray-200")}>{x.label}: {fmtDate(x.date)}{dd === 0 ? " (today)" : " (" + dd + "d)"}</span>);
          })}
        </div>
      )}
      {(list.length > 0 || textDetails.length > 0) && (
        <button type="button" onClick={function(){setOpen(!open)}} className="text-xs text-indigo-600 hover:text-indigo-800 font-medium">{open ? "Hide" : "Show"} checklist and details</button>
      )}
      {open && (
        <div className="space-y-3 border-t border-gray-100 pt-3">
          {list.length > 0 && (
            <div className="space-y-1">
              {list.map(function(c) {
                return (
                  <label key={c.id} className="flex items-center gap-2 text-sm cursor-pointer">
                    <input type="checkbox" checked={!!c.done} onChange={function(){toggle(c.id)}} className="rounded border-gray-300 accent-indigo-600" />
                    <span className={c.done ? "line-through text-gray-400" : "text-gray-700"}>{c.label}</span>
                  </label>
                );
              })}
            </div>
          )}
          {textDetails.length > 0 && (
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-xs">
              {textDetails.map(function(f) { return (<div key={f.key}><dt className="text-gray-400 inline">{f.label}: </dt><dd className="text-gray-700 inline">{a.details[f.key]}</dd></div>); })}
            </dl>
          )}
        </div>
      )}
    </div>
  );
}

function PrepPlanner(props) {
  var auditions = props.auditions;
  var readiness = props.readiness;
  var onSetReadiness = props.onSetReadiness;
  var practiceLog = props.practiceLog;
  var settings = props.settings;
  var onSwitchTab = props.onSwitchTab;
  var onUnifyExcerpt = props.onUnifyExcerpt;
  var onSavePerformance = props.onSavePerformance;
  var milestonesList = props.milestones || [];
  var [typeFilter, setTypeFilter] = useState("all");

  var allActive = auditions.filter(isActive);
  var typesPresent = TYPE_ORDER.filter(function(id) { return allActive.some(function(a) { return getType(a).id === id; }); });
  var activeFilter = typesPresent.indexOf(typeFilter) >= 0 ? typeFilter : "all";
  var active = activeFilter === "all" ? allActive : allActive.filter(function(a) { return getType(a).id === activeFilter; });

  var excerptMap = useMemo(function() {
    var map = {};
    active.forEach(function(a) {
      (a.excerpts || []).forEach(function(e) {
        var key = normExcerpt(e);
        if (!map[key]) map[key] = {key: key, label: excLabel(e), auditions: [], excerptIds: []};
        map[key].auditions.push({id: a.id, perf: a, orchestra: getShortName(a), date: a.date, daysLeft: daysUntil(a.date)});
        map[key].excerptIds.push(e.id);
      });
    });
    return map;
  }, [auditions, activeFilter]);

  var scored = useMemo(function() {
    return Object.values(excerptMap).map(function(ex) {
      var closestDays = Math.min.apply(null, ex.auditions.map(function(a){return a.daysLeft}));
      var n = ex.auditions.length;
      var rLevel = readiness[ex.key] || "Not Started";
      var score = Math.max(0, closestDays) + (RVAL[rLevel] * 15) + (n * -20);
      return {...ex, closestDays: closestDays, numAuditions: n, readinessLevel: rLevel, score: score};
    }).sort(function(a,b){return a.score - b.score});
  }, [excerptMap, readiness]);

  var practiceTotals = useMemo(function() {
    var t = {};
    // Build a lookup from excerptId → normKey
    var excNormMap = {};
    auditions.forEach(function(a) {
      (a.excerpts || []).forEach(function(e) {
        excNormMap[e.id] = normExcerpt(e);
      });
    });
    practiceLog.forEach(function(p) {
      var key = excNormMap[p.excerptId];
      if (!key) return;
      t[key] = (t[key] || 0) + p.minutes;
    });
    return t;
  }, [practiceLog, auditions]);

  var practiceByExcerpt = useMemo(function() {
    var map = {};
    // Build a lookup from excerptId → normKey
    var excNormMap = {};
    auditions.forEach(function(a) {
      (a.excerpts || []).forEach(function(e) {
        excNormMap[e.id] = normExcerpt(e);
      });
    });
    practiceLog.forEach(function(p) {
      var key = excNormMap[p.excerptId];
      if (!key) return;
      if (!map[key]) map[key] = [];
      map[key].push(p);
    });
    return map;
  }, [practiceLog, auditions]);

  var thisWeek = scored.filter(function(e){return e.closestDays <= 7});
  var nextWeeks = scored.filter(function(e){return e.closestDays > 7 && e.closestDays <= 21});
  var later = scored.filter(function(e){return e.closestDays > 21});
  var highROI = scored.filter(function(e){return e.numAuditions >= 2});

  function ExRow(rowProps) {
    var ex = rowProps.ex;
    var practiced = practiceTotals[ex.key] || 0;
    var sessions = practiceByExcerpt[ex.key] || [];
    var [showHistory, setShowHistory] = useState(false);

    var daysSincePractice = null;
    if (sessions.length > 0) {
      var dates = sessions.map(function(s) { return s.date; }).sort().reverse();
      var lastDate = new Date(dates[0] + "T12:00:00");
      var now = new Date();
      now.setHours(0,0,0,0);
      lastDate.setHours(0,0,0,0);
      daysSincePractice = Math.floor((now - lastDate) / 864e5);
    }
    var needsNudge = (sessions.length === 0 && practiced === 0) || (daysSincePractice !== null && daysSincePractice >= 3);

    var birdMessages = [
      "Psst... you haven't practiced this in " + (daysSincePractice || "a while") + " days. Time to look at it?",
      "Hey! This one misses you. It's been " + (daysSincePractice || "a while") + " days!",
      "Chirp! " + (daysSincePractice || "A few") + " days without this one. Give it some love?",
    ];
    var noPracticeMessages = [
      "Psst... you haven't practiced this one yet!",
      "This one is waiting for its first practice session!",
      "Hey! Don't forget about this one — give it a try?",
    ];
    var nudgeMsg = sessions.length === 0 ? noPracticeMessages[Math.floor(Math.random() * noPracticeMessages.length)] : birdMessages[Math.floor(Math.random() * birdMessages.length)];

    return (
      <div className="bg-white border border-gray-200 rounded-lg p-3 space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div className="flex-1 min-w-0">
            <div className="font-medium text-gray-900 text-sm">{ex.label}</div>
            <div className="flex flex-wrap gap-1 mt-1">
              {ex.auditions.map(function(a, i) {
                return (<PerfTag key={i} perf={a.perf} suffix={a.daysLeft === Infinity ? "" : " (" + (a.daysLeft < 0 ? "past" : a.daysLeft === 0 ? "today" : a.daysLeft + "d") + ")"} />);
              })}
            </div>
          </div>
          <div className="flex flex-col items-end gap-1 shrink-0">
            {ex.numAuditions > 1 && (<span className="text-xs bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-full font-medium">x{ex.numAuditions} programs</span>)}
            {practiced > 0 && (
              <button onClick={function(){setShowHistory(!showHistory)}} className="text-xs text-indigo-500 hover:text-indigo-700 font-medium flex items-center gap-1 transition-colors">
                {minsToHM(practiced)} practiced
                <span className={"inline-block transition-transform " + (showHistory ? "rotate-180" : "")} style={{fontSize: 10}}>▼</span>
              </button>
            )}
            {sessions.length === 0 && practiced === 0 && (
              <span className="text-xs text-gray-300 italic">No sessions yet</span>
            )}
          </div>
        </div>
        {needsNudge && (
          <div className="flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            <span className="text-lg shrink-0">🐦</span>
            <div className="relative">
              <div className="absolute -left-1 top-1.5 w-2 h-2 bg-amber-50 border-l border-b border-amber-200 rotate-45 -ml-1.5" />
              <p className="text-xs text-amber-800 italic relative z-10">{nudgeMsg}</p>
            </div>
          </div>
        )}
        <div className="flex items-center gap-1 flex-wrap">
          <span className="text-xs text-gray-500 mr-1">Readiness:</span>
          {READINESS.map(function(r) {
            return (
              <button key={r} onClick={function(){onSetReadiness(ex.key, r)}} className={"text-xs px-2 py-0.5 rounded-full transition-colors " + (ex.readinessLevel === r ? READINESS_COLORS[r] : "bg-gray-50 text-gray-400 hover:bg-gray-100")}>
                {r}
              </button>
            );
          })}
        </div>
        {showHistory && sessions.length > 0 && (
          <div className="border-t border-gray-100 pt-2 mt-1 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-gray-500">Practice History</span>
              <span className="text-xs text-gray-400">{sessions.length} session{sessions.length !== 1 ? "s" : ""}</span>
            </div>
            {sessions.map(function(p) {
              var hasLongNote = p.note && (p.note.length > 60 || p.note.indexOf("\n") >= 0);
              return (<PlannerSessionRow key={p.id} p={p} hasLongNote={hasLongNote} />);
            })}
          </div>
        )}
      </div>
    );
  }

  function PlannerSessionRow(rowProps) {
    var p = rowProps.p;
    var hasLongNote = rowProps.hasLongNote;
    var [noteOpen, setNoteOpen] = useState(false);
    return (
      <div className="bg-gray-50 rounded-lg px-3 py-2 text-xs">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <span className="text-gray-400 shrink-0">{fmtDate(p.date)}</span>
            <span className="text-indigo-600 font-medium shrink-0">{minsToHM(p.minutes)}</span>
            {p.note && !hasLongNote && (<span className="text-gray-500 truncate">— {p.note}</span>)}
          </div>
          {hasLongNote && (
            <button onClick={function(){setNoteOpen(!noteOpen)}} className="text-indigo-500 hover:text-indigo-700 font-medium ml-2 shrink-0 flex items-center gap-0.5">
              📝 {noteOpen ? "hide" : "notes"}
            </button>
          )}
        </div>
        {noteOpen && p.note && (
          <div className="mt-1.5 bg-white border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-700 whitespace-pre-wrap">{p.note}</div>
        )}
      </div>
    );
  }

  function Section(secProps) {
    if (!secProps.items.length) return null;
    return (
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <h4 className={"text-sm font-semibold " + secProps.color}>{secProps.title}</h4>
          <span className="text-xs text-gray-400">{secProps.sub}</span>
        </div>
        {secProps.items.map(function(ex) { return (<ExRow key={ex.key} ex={ex} />); })}
      </div>
    );
  }

  var [showRanking, setShowRanking] = useState(true);
  var [showROI, setShowROI] = useState(false);
  var [showOverlapFinder, setShowOverlapFinder] = useState(false);

  // Find fuzzy near-matches across auditions that aren't already unified
  var fuzzyOverlaps = useMemo(function() {
    var allExcerpts = [];
    active.forEach(function(a) {
      (a.excerpts || []).forEach(function(e) {
        allExcerpts.push({...e, _auditionId: a.id, _orchestra: a.orchestra, _shortName: getShortName(a)});
      });
    });
    var pairs = [];
    var seen = {};
    for (var i = 0; i < allExcerpts.length; i++) {
      for (var j = i + 1; j < allExcerpts.length; j++) {
        var a = allExcerpts[i];
        var b = allExcerpts[j];
        if (a._auditionId === b._auditionId) continue;
        if (normExcerpt(a) === normExcerpt(b)) continue; // Already unified
        var overlap = wordOverlap(excerptCore(a), excerptCore(b));
        if (overlap >= 0.5) {
          var pairKey = [normExcerpt(a), normExcerpt(b)].sort().join("|||");
          if (seen[pairKey]) continue;
          seen[pairKey] = true;
          pairs.push({a: a, b: b, score: overlap});
        }
      }
    }
    pairs.sort(function(x, y) { return y.score - x.score; });
    return pairs;
  }, [auditions, activeFilter]);

  if (!allActive.length) return (<p className="text-sm text-gray-400 text-center py-8">Nothing upcoming to plan for. Add a performance to get started.</p>);

  return (
    <div className="space-y-5">
      {typesPresent.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          <button type="button" onClick={function(){setTypeFilter("all")}} className={"text-xs px-2.5 py-1 rounded-full transition-colors " + (activeFilter === "all" ? "bg-gray-800 text-white" : "bg-white text-gray-500 ring-1 ring-inset ring-gray-200 hover:bg-gray-100")}>Everything</button>
          {typesPresent.map(function(id) {
            var t = PERFORMANCE_TYPES[id];
            return (<button key={id} type="button" onClick={function(){setTypeFilter(id)}} className={"text-xs px-2.5 py-1 rounded-full transition-colors " + (activeFilter === id ? t.chipOn : "bg-white text-gray-500 ring-1 ring-inset ring-gray-200 hover:bg-gray-100")}><span aria-hidden="true">{t.icon}</span> {t.short}</button>);
          })}
        </div>
      )}
      <RunThroughPanel auditions={auditions} milestones={milestonesList} onSwitchTab={onSwitchTab} />
      <div className="space-y-3">
        {active.slice().sort(function(a, b) { return daysUntil(a.date) - daysUntil(b.date); }).map(function(a) {
          return (<PrepCard key={a.id} perf={a} readiness={readiness} onSave={onSavePerformance} />);
        })}
      </div>
      {!scored.length && (<p className="text-sm text-gray-400 text-center py-4">Add repertoire to your performances to see what to practice first.</p>)}
      {scored.length > 0 && (<>
      <div className="bg-gray-50 border border-gray-200 rounded-xl overflow-hidden">
        <button onClick={function(){setShowRanking(!showRanking)}} className="w-full px-4 py-3 flex items-center justify-between hover:bg-gray-100 transition-colors">
          <div>
            <h4 className="text-sm font-semibold text-gray-700 text-left">Full Priority Ranking</h4>
            <p className="text-xs text-gray-500 text-left">Scored by how soon, how many programs, and how ready</p>
          </div>
          <span className={"text-gray-400 transition-transform " + (showRanking ? "rotate-180" : "")}>▼</span>
        </button>
        {showRanking && (
          <div className="px-4 pb-3 space-y-1">
            {scored.map(function(ex, i) {
              return (
                <div key={ex.key} className="flex items-center gap-2 text-sm py-1">
                  <span className={"w-6 text-right font-bold " + (i < 3 ? "text-red-600" : i < 8 ? "text-amber-600" : "text-gray-400")}>{i + 1}</span>
                  <span className="flex-1 text-gray-800">{ex.label}</span>
                  <span className="text-xs text-gray-400">{ex.closestDays <= 0 ? "past" : ex.closestDays + "d"}</span>
                  {ex.numAuditions > 1 && (<span className="text-xs text-emerald-600">x{ex.numAuditions}</span>)}
                  <RBadge level={ex.readinessLevel} />
                </div>
              );
            })}
          </div>
        )}
      </div>
      {highROI.length > 0 && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl overflow-hidden">
          <button onClick={function(){setShowROI(!showROI)}} className="w-full px-4 py-3 flex items-center justify-between hover:bg-emerald-100 transition-colors">
            <div>
              <h4 className="text-sm font-semibold text-emerald-800 text-left">Most mileage: on more than one program</h4>
              <p className="text-xs text-emerald-600 text-left">Nail these to cover ground across performances</p>
            </div>
            <span className={"text-emerald-400 transition-transform " + (showROI ? "rotate-180" : "")}>▼</span>
          </button>
          {showROI && (
            <div className="px-4 pb-3 space-y-1">
              {highROI.map(function(ex) {
                return (
                  <div key={ex.key} className="flex items-center justify-between text-sm">
                    <span className="text-emerald-800">{ex.label}</span>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-emerald-600 font-medium">x{ex.numAuditions}</span>
                      <RBadge level={ex.readinessLevel} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
      {fuzzyOverlaps.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl overflow-hidden">
          <button onClick={function(){setShowOverlapFinder(!showOverlapFinder)}} className="w-full px-4 py-3 flex items-center justify-between hover:bg-amber-100 transition-colors">
            <div>
              <h4 className="text-sm font-semibold text-amber-800 text-left">🔗 Similar repertoire across performances ({fuzzyOverlaps.length})</h4>
              <p className="text-xs text-amber-600 text-left">Unify names so practice counts for both</p>
            </div>
            <span className={"text-amber-400 transition-transform " + (showOverlapFinder ? "rotate-180" : "")}>▼</span>
          </button>
          {showOverlapFinder && (
            <div className="px-4 pb-3 space-y-2">
              {fuzzyOverlaps.map(function(pair, idx) {
                return (
                  <div key={idx} className="bg-white border border-amber-200 rounded-lg p-3 space-y-2">
                    <div className="flex items-start gap-2">
                      <div className="flex-1 min-w-0">
                        <div className="text-xs text-gray-500">{pair.a._shortName}</div>
                        <div className="text-sm font-medium text-gray-800">{excLabel(pair.a)}</div>
                      </div>
                      <div className="text-gray-300 self-center text-lg">⇄</div>
                      <div className="flex-1 min-w-0">
                        <div className="text-xs text-gray-500">{pair.b._shortName}</div>
                        <div className="text-sm font-medium text-gray-800">{excLabel(pair.b)}</div>
                      </div>
                    </div>
                    <div className="flex gap-2 justify-end flex-wrap">
                      <button onClick={function(){onUnifyExcerpt(pair.b._auditionId, pair.b.id, pair.a)}} className="text-xs bg-amber-100 text-amber-800 px-3 py-1 rounded-lg hover:bg-amber-200">
                        Use "{excLabel(pair.a)}"
                      </button>
                      <button onClick={function(){onUnifyExcerpt(pair.a._auditionId, pair.a.id, pair.b)}} className="text-xs bg-amber-100 text-amber-800 px-3 py-1 rounded-lg hover:bg-amber-200">
                        Use "{excLabel(pair.b)}"
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
      <Section title="🔴 This Week" sub="Performing within 7 days" color="text-red-700" items={thisWeek} />
      <Section title="🟡 Next 2-3 Weeks" sub="Performing within 21 days" color="text-amber-700" items={nextWeeks} />
      <Section title="🟢 Can Build Over Time" sub="21+ days out" color="text-gray-600" items={later} />
      </>)}
    </div>
  );
}

function PracticeChart(props) {
  var practiceLog = props.practiceLog;
  var [range, setRange] = useState("7days");

  var chartData = useMemo(function() {
    var today = new Date();
    today.setHours(0,0,0,0);
    var dayNames = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];

    function buildDays(count) {
      var days = [];
      for (var i = count - 1; i >= 0; i--) {
        var d = new Date(today);
        d.setDate(d.getDate() - i);
        days.push(localDateStr(d));
      }
      var dayMap = {};
      days.forEach(function(k) { dayMap[k] = 0; });
      practiceLog.forEach(function(p) {
        if (dayMap[p.date] !== undefined) dayMap[p.date] += p.minutes;
      });
      return days.map(function(d) {
        var dt = new Date(d + "T12:00:00");
        return { label: dayNames[dt.getDay()] + " " + (dt.getMonth()+1) + "/" + dt.getDate(), value: dayMap[d] };
      });
    }

    if (range === "3days") return buildDays(3);
    if (range === "7days") return buildDays(7);
    if (range === "14days") return buildDays(14);

    if (range === "weeks") {
      var weeks = [];
      for (var w = 7; w >= 0; w--) {
        var weekStart = new Date(today);
        weekStart.setDate(weekStart.getDate() - weekStart.getDay() - (w * 7));
        var weekEnd = new Date(weekStart);
        weekEnd.setDate(weekEnd.getDate() + 6);
        weeks.push({ start: weekStart, end: weekEnd, startStr: localDateStr(weekStart), endStr: localDateStr(weekEnd), minutes: 0 });
      }
      practiceLog.forEach(function(p) {
        if (!p.date) return;
        weeks.forEach(function(wk) {
          if (p.date >= wk.startStr && p.date <= wk.endStr) wk.minutes += p.minutes;
        });
      });
      return weeks.map(function(wk) {
        return { label: (wk.start.getMonth()+1) + "/" + wk.start.getDate(), value: wk.minutes };
      });
    }

    var months = [];
    for (var m = 5; m >= 0; m--) {
      var md = new Date(today.getFullYear(), today.getMonth() - m, 1);
      var key = localDateStr(md).slice(0, 7);
      var monthNames = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
      months.push({ key: key, label: monthNames[md.getMonth()], minutes: 0 });
    }
    practiceLog.forEach(function(p) {
      if (!p.date) return;
      var pk = p.date.slice(0, 7);
      months.forEach(function(mo) {
        if (mo.key === pk) mo.minutes += p.minutes;
      });
    });
    return months.map(function(mo) {
      return { label: mo.label, value: mo.minutes };
    });
  }, [practiceLog, range]);

  var maxVal = Math.max.apply(null, chartData.map(function(d) { return d.value; }).concat([1]));

  return (
    <div className="bg-white border border-gray-200/70 rounded-2xl shadow-sm p-4 space-y-3">
      <div className="flex items-center justify-between">
        <h4 className="text-sm font-medium text-gray-700">📊 Practice Overview</h4>
        <div className="flex gap-1">
          {[["7days","7 Days"],["14days","14 Days"],["weeks","8 Weeks"],["months","6 Months"]].map(function(item) {
            return (
              <button key={item[0]} onClick={function(){setRange(item[0])}} className={"text-xs px-2 py-1 rounded transition-colors " + (range === item[0] ? "bg-indigo-100 text-indigo-700 font-medium" : "text-gray-400 hover:text-gray-600")}>
                {item[1]}
              </button>
            );
          })}
        </div>
      </div>
      <div className="flex items-end gap-1" style={{height: 120}}>
        {chartData.map(function(d, i) {
          var pct = maxVal > 0 ? (d.value / maxVal) * 100 : 0;
          var barH = Math.max(pct, d.value > 0 ? 4 : 0);
          return (
            <div key={i} className="flex-1 flex flex-col items-center justify-end h-full relative">
              {d.value > 0 && (
                <div className="text-xs text-indigo-600 font-medium mb-0.5" style={{fontSize: 9}}>{minsToHM(d.value)}</div>
              )}
              <div className={"w-full rounded-t transition-all duration-300 " + (d.value > 0 ? "bg-indigo-500" : "bg-gray-100")} style={{height: barH + "%", minHeight: d.value > 0 ? 3 : 1}} />
            </div>
          );
        })}
      </div>
      <div className="flex gap-1">
        {chartData.map(function(d, i) {
          return (<div key={i} className="flex-1 text-center"><span className="text-gray-400 block leading-tight" style={{fontSize: 9}}>{d.label}</span></div>);
        })}
      </div>
      <div className="text-center text-xs text-gray-400">
        Total: <span className="text-indigo-600 font-medium">{minsToHM(chartData.reduce(function(s,d){return s+d.value},0))}</span>
      </div>
    </div>
  );
}

function NotepadModal(props) {
  var value = props.value;
  var onChange = props.onChange;
  var onClose = props.onClose;
  var excerptLabel = props.excerptLabel || "";
  var minutes = props.minutes || "";
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg flex flex-col overflow-hidden" style={{height: "min(520px, 75vh)"}} onClick={function(e){e.stopPropagation()}}>
        <div className="border-b border-gray-100 px-5 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-lg">📝</span>
            <span className="font-semibold text-gray-800 text-sm">Practice Notes</span>
          </div>
          <button onClick={onClose} className="text-gray-300 hover:text-gray-600 text-lg transition-colors">✕</button>
        </div>
        {(excerptLabel || minutes) && (
          <div className="px-5 py-2 bg-gray-50 border-b border-gray-100 flex items-center gap-3">
            {excerptLabel && <span className="text-sm text-indigo-700 font-medium">{excerptLabel}</span>}
            {minutes && <span className="text-xs text-gray-400 bg-white border border-gray-200 rounded-full px-2 py-0.5">{minutes} min</span>}
          </div>
        )}
        <div className="flex-1 overflow-hidden">
          <textarea className="w-full h-full resize-none px-5 py-4 text-sm text-gray-800 bg-white focus:outline-none leading-relaxed" value={value} onChange={function(e){onChange(e.target.value)}} placeholder="What did you work on? How did it feel? What needs attention next time?" autoFocus />
        </div>
        <div className="border-t border-gray-100 px-5 py-3 flex items-center justify-between">
          <span className="text-xs text-gray-400">{value.length > 0 ? value.split(/\s+/).filter(Boolean).length + " words" : "Start writing..."}</span>
          <button onClick={onClose} className="bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium px-4 py-1.5 rounded-lg transition-colors">Done</button>
        </div>
      </div>
    </div>
  );
}

function ExpandableNote(props) {
  var note = props.note;
  var [expanded, setExpanded] = useState(false);
  if (!note) return null;
  var isLong = note.length > 50 || note.indexOf("\n") >= 0;
  if (!isLong) return <span className="text-gray-400 ml-2">— {note}</span>;
  var preview = note.slice(0, 50).split("\n")[0];
  if (!expanded) {
    return (
      <span className="ml-2">
        <span className="text-gray-400">— {preview}...</span>
        <button onClick={function(e){e.stopPropagation(); setExpanded(true)}} className="text-indigo-500 hover:text-indigo-700 text-xs ml-1 font-medium">more</button>
      </span>
    );
  }
  return (
    <div className="mt-1.5 ml-0">
      <div className="bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-700 whitespace-pre-wrap">{note}</div>
      <button onClick={function(e){e.stopPropagation(); setExpanded(false)}} className="text-indigo-500 hover:text-indigo-700 text-xs mt-1 font-medium">show less</button>
    </div>
  );
}

function EditablePracticeEntry(props) {
  var p = props.entry;
  var onDelete = props.onDelete;
  var onUpdate = props.onUpdate;
  var [editing, setEditing] = useState(false);
  var [editMins, setEditMins] = useState(p.minutes);
  var [editNote, setEditNote] = useState(p.note || "");
  var [notepadOpen, setNotepadOpen] = useState(false);

  function save() {
    var newMins = parseInt(editMins, 10);
    if (!newMins || newMins < 1) return;
    onUpdate(p.id, {minutes: newMins, note: editNote});
    setEditing(false);
  }

  function cancel() {
    setEditMins(p.minutes);
    setEditNote(p.note || "");
    setEditing(false);
  }

  if (editing) {
    return (
      <div className="bg-white border border-indigo-200 rounded-lg px-3 py-2 text-sm space-y-2">
        <div className="flex items-center gap-2">
          <span className="font-medium text-gray-700">{p.label}</span>
          <span className="text-gray-400">({p.short || p.orchestra})</span>
        </div>
        <div className="flex gap-2 items-end flex-wrap">
          <div className="flex flex-col gap-1">
            <label className="text-xs text-gray-500">Minutes</label>
            <input type="number" className="border border-gray-300 rounded-lg px-2 py-1 text-sm w-20" value={editMins} onChange={function(e){setEditMins(e.target.value)}} min={1} />
          </div>
          <button onClick={function(){setNotepadOpen(true)}} className={"flex items-center gap-1 text-xs px-2 py-1 rounded-lg border transition-colors " + (editNote ? "bg-indigo-50 border-indigo-200 text-indigo-700" : "bg-gray-50 border-gray-200 text-gray-400")}>
            📝 {editNote ? "Edit note" : "Add note"}
          </button>
          <button onClick={save} className="text-xs bg-indigo-600 text-white px-3 py-1 rounded-lg hover:bg-indigo-700">Save</button>
          <button onClick={cancel} className="text-xs text-gray-400 hover:text-gray-600 px-2 py-1">Cancel</button>
        </div>
        {notepadOpen && (
          <NotepadModal value={editNote} onChange={setEditNote} onClose={function(){setNotepadOpen(false)}} excerptLabel={p.label} minutes={String(editMins)} />
        )}
      </div>
    );
  }

  var hasLongNote = p.note && (p.note.length > 50 || (p.note.match && p.note.match(/\n/)));

  return (
    <div className="bg-white border border-gray-100 rounded-lg px-3 py-2 text-sm">
      <div className="flex items-center justify-between">
        <div className="flex-1 min-w-0">
          <span className="font-medium text-gray-700">{p.label}</span>
          <span className="text-gray-400 ml-2">({p.short || p.orchestra})</span>
          {p.note && !hasLongNote && (<ExpandableNote note={p.note} />)}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-indigo-600 font-medium">{minsToHM(p.minutes)}</span>
          <button onClick={function(){setEditing(true)}} className="text-gray-300 hover:text-indigo-500 text-xs" title="Edit">✎</button>
          <button onClick={function(){onDelete(p.id)}} className="text-gray-300 hover:text-red-400">&times;</button>
        </div>
      </div>
      {hasLongNote && (<ExpandableNote note={p.note} />)}
    </div>
  );
}

function PracticeTab(props) {
  var auditions = props.auditions;
  var practiceLog = props.practiceLog;
  var onAdd = props.onAdd;
  var onDelete = props.onDelete;
  var onUpdate = props.onUpdate;
  var settings = props.settings;

  // Consolidate overlapping excerpts across auditions using normExcerpt key
  var allEx = useMemo(function() {
    var map = {};
    auditions.forEach(function(a) {
      var short = getShortName(a);
      (a.excerpts || []).forEach(function(e) {
        var key = normExcerpt(e);
        if (!map[key]) {
          map[key] = {normKey: key, label: excLabel(e), auditions: [], excerptIds: []};
        }
        map[key].auditions.push({auditionId: a.id, excerptId: e.id, orchestra: a.orchestra, short: short});
        map[key].excerptIds.push(e.id);
      });
    });
    return Object.values(map);
  }, [auditions]);

  var [sel, setSel] = useState("");
  var [mins, setMins] = useState("");
  var [note, setNote] = useState("");
  var [birdMsg, setBirdMsg] = useState(null);
  var [notepadOpen, setNotepadOpen] = useState(false);

  function submit() {
    if (!sel || !mins) return;
    var ex = allEx.find(function(e){return e.normKey === sel});
    if (!ex) return;
    // Pick the first audition as the "primary" for the DB record, but store normKey for cross-audition matching
    var primary = ex.auditions[0];
    var shortNames = ex.auditions.map(function(a){return a.short}).filter(function(v,i,arr){return arr.indexOf(v)===i}).join(", ");
    onAdd({id: gid(), excerptId: primary.excerptId, auditionId: primary.auditionId, label: ex.label, orchestra: primary.orchestra, short: shortNames, minutes: parseInt(mins, 10), note: note, date: localDateStr()});
    setMins("");
    setNote("");
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <TimerWidget defaultMins={settings.excerptTimerMins} mode="excerpt" onComplete={function(){setBirdMsg("Time to move on! 🎵")}} />
        <TimerWidget defaultMins={settings.sessionTimerMins} mode="session" onComplete={function(){setBirdMsg("Time to stop! Great work today. 🎶")}} />
      </div>
      {birdMsg && (<BirdPopup message={birdMsg} onClose={function(){setBirdMsg(null)}} />)}
      <PracticeChart practiceLog={practiceLog} />
      <div className="bg-white border border-gray-200/70 rounded-2xl shadow-sm p-4 space-y-3">
        <h4 className="text-sm font-medium text-gray-700">Log Practice</h4>
        {allEx.length === 0 ? (
          <p className="text-sm text-gray-500">Add repertoire to a performance first.</p>
        ) : (
          <div className="space-y-3">
            <div className="flex gap-2 flex-wrap items-end">
              <div className="flex flex-col gap-1 flex-1 min-w-48">
                <label className="text-xs font-medium text-gray-600">What did you practice?</label>
                <select className="border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white" value={sel} onChange={function(e){setSel(e.target.value)}}>
                  <option value="">Select...</option>
                  {allEx.map(function(e) {
                    var names = e.auditions.map(function(a){return a.short}).filter(function(v,i,arr){return arr.indexOf(v)===i}).join(", ");
                    return (<option key={e.normKey} value={e.normKey}>{names}: {e.label}{e.auditions.length > 1 ? " (" + e.auditions.length + " programs)" : ""}</option>);
                  })}
                </select>
              </div>
              <Inp label="Minutes" type="number" value={mins} onChange={function(e){setMins(e.target.value)}} placeholder="30" style={{width:80}} />
              <Btn onClick={submit} disabled={!sel || !mins}>Log</Btn>
            </div>
            {(function() {
              var selEx = sel ? allEx.find(function(e){return e.normKey === sel}) : null;
              if (!selEx || selEx.auditions.length <= 1) return null;
              return (
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs text-emerald-700 font-medium">✓ Counts for:</span>
                  {selEx.auditions.map(function(a, i) {
                    return (<span key={i} className="text-xs bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-full border border-emerald-200">{a.short}</span>);
                  })}
                </div>
              );
            })()}
            <div className="flex items-start gap-2">
              <button onClick={function(){setNotepadOpen(true)}} className={"flex items-center gap-2 text-sm px-3 py-2 rounded-lg border transition-colors w-full text-left " + (note ? "bg-indigo-50 border-indigo-200 text-indigo-800" : "bg-gray-50 border-gray-200 text-gray-400 hover:bg-gray-100 hover:text-gray-600")}>
                <span>📝</span>
                {note ? (<span className="flex-1 truncate">{note.split("\n")[0]}</span>) : (<span className="flex-1">Add practice notes...</span>)}
                {note && <span className="text-xs text-indigo-400 shrink-0">{note.split(/\s+/).filter(Boolean).length}w</span>}
              </button>
              {note && (<button onClick={function(){setNote("")}} className="text-gray-300 hover:text-red-400 mt-2 shrink-0" title="Clear note">&times;</button>)}
            </div>
          </div>
        )}
      </div>
      {notepadOpen && (function() {
        var selEx = sel ? allEx.find(function(e){return e.normKey === sel}) : null;
        var label = selEx ? selEx.auditions.map(function(a){return a.short}).filter(function(v,i,arr){return arr.indexOf(v)===i}).join(", ") + ": " + selEx.label : "";
        return <NotepadModal value={note} onChange={setNote} onClose={function(){setNotepadOpen(false)}} excerptLabel={label} minutes={mins} />;
      })()}
      {practiceLog.length > 0 && (function() {
        var grouped = {};
        practiceLog.slice(0, 50).forEach(function(p) {
          var key = p.date || "Unknown";
          if (!grouped[key]) grouped[key] = [];
          grouped[key].push(p);
        });
        var sortedDates = Object.keys(grouped).sort(function(a, b) { return b.localeCompare(a); });
        var today = localDateStr();
        var yd = new Date(); yd.setDate(yd.getDate() - 1);
        var yesterday = localDateStr(yd);
        function dateLabel(d) {
          if (d === today) return "Today";
          if (d === yesterday) return "Yesterday";
          if (d === "Unknown") return "Unknown Date";
          return fmtDate(d);
        }
        function dayTotal(entries) {
          return entries.reduce(function(s, p) { return s + p.minutes; }, 0);
        }
        return (
          <div className="space-y-4">
            <h4 className="text-sm font-medium text-gray-600">Recent Sessions</h4>
            {sortedDates.map(function(date) {
              var entries = grouped[date];
              return (
                <div key={date} className="space-y-1">
                  <div className="flex items-center justify-between border-b border-gray-200 pb-1 mb-1">
                    <span className="text-xs font-semibold text-gray-500 uppercase tracking-wide">{dateLabel(date)}</span>
                    <span className="text-xs text-indigo-500 font-medium">{minsToHM(dayTotal(entries))}</span>
                  </div>
                  {entries.map(function(p) {
                    return (<EditablePracticeEntry key={p.id} entry={p} onDelete={onDelete} onUpdate={onUpdate} />);
                  })}
                </div>
              );
            })}
          </div>
        );
      })()}
      {practiceLog.length > 0 && (
        <div className="space-y-1">
          <h4 className="text-sm font-medium text-gray-600">Totals by Piece</h4>
          {(function() {
            // Build a lookup from excerptId → normKey
            var excNormMap = {};
            auditions.forEach(function(a) {
              (a.excerpts || []).forEach(function(e) {
                excNormMap[e.id] = normExcerpt(e);
              });
            });
            // Group practice log by normalized excerpt key
            var grouped = {};
            practiceLog.forEach(function(p) {
              var nk = excNormMap[p.excerptId] || p.excerptId;
              if (!grouped[nk]) grouped[nk] = {label: p.label, orchestras: {}, minutes: 0};
              grouped[nk].minutes += p.minutes;
              var orchName = p.short || p.orchestra;
              if (orchName) grouped[nk].orchestras[orchName] = true;
            });
            // Also add orchestras from current audition data for overlapping excerpts
            allEx.forEach(function(ex) {
              if (grouped[ex.normKey]) {
                ex.auditions.forEach(function(a) { grouped[ex.normKey].orchestras[a.short] = true; });
              }
            });
            return Object.values(grouped).sort(function(a,b){return b.minutes - a.minutes}).map(function(s, i) {
              var orchList = Object.keys(s.orchestras).join(", ");
              return (
                <div key={i} className="flex justify-between text-sm bg-gray-50 rounded-lg px-3 py-2">
                  <span>{s.label} <span className="text-gray-400">({orchList})</span>{Object.keys(s.orchestras).length > 1 && <span className="text-emerald-600 text-xs ml-1 font-medium">×{Object.keys(s.orchestras).length}</span>}</span>
                  <span className="font-medium text-indigo-600">{minsToHM(s.minutes)}</span>
                </div>
              );
            });
          })()}
        </div>
      )}
    </div>
  );
}

function ConductorAvatar(props) {
  var mood = props.mood || "idle";
  var size = props.size || 48;
  var eyeL = mood === "thinking" ? "—" : mood === "happy" ? "◠" : "●";
  var eyeR = mood === "thinking" ? "—" : mood === "happy" ? "◠" : "●";
  var mouth = mood === "happy" ? "◡" : mood === "thinking" ? "○" : "‿";
  var hatTilt = mood === "happy" ? -5 : mood === "thinking" ? 5 : 0;
  var batonAngle = mood === "thinking" ? 20 : mood === "happy" ? -15 : 0;
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" className={mood === "thinking" ? "animate-pulse" : ""}>
      <ellipse cx="50" cy="88" rx="22" ry="14" fill="#1e1b4b" />
      <ellipse cx="50" cy="85" rx="10" ry="8" fill="white" opacity="0.9" />
      <polygon points="45,78 50,81 55,78 55,84 50,81 45,84" fill="#ef4444" />
      <circle cx="50" cy="55" r="22" fill="#fcd34d" />
      <circle cx="36" cy="60" r="5" fill="#fca5a5" opacity="0.5" />
      <circle cx="64" cy="60" r="5" fill="#fca5a5" opacity="0.5" />
      <text x="40" y="56" textAnchor="middle" fontSize="10" fill="#1e1b4b">{eyeL}</text>
      <text x="60" y="56" textAnchor="middle" fontSize="10" fill="#1e1b4b">{eyeR}</text>
      <text x="50" y="68" textAnchor="middle" fontSize={mood === "happy" ? "14" : "10"} fill="#1e1b4b">{mouth}</text>
      <g transform={"rotate(" + hatTilt + " 50 30)"}>
        <rect x="32" y="18" width="36" height="22" rx="3" fill="#1e1b4b" />
        <rect x="27" y="37" width="46" height="5" rx="2" fill="#1e1b4b" />
        <rect x="34" y="30" width="32" height="3" rx="1" fill="#8a2f3a" />
      </g>
      <g transform={"rotate(" + batonAngle + " 76 70)"}>
        <line x1="74" y1="70" x2="96" y2="50" stroke="#92400e" strokeWidth="2.5" strokeLinecap="round" />
        <circle cx="96" cy="49" r="2" fill="white" />
      </g>
    </svg>
  );
}

function ConductorChat(props) {
  var auditions = props.auditions;
  var practiceLog = props.practiceLog;
  var readiness = props.readiness;
  var [open, setOpen] = useState(false);
  var messages = props.messages;
  var setMessages = props.onSetMessages;
  var [input, setInput] = useState("");
  var [loading, setLoading] = useState(false);
  var messagesEndRef = useRef(null);

  var mood = loading ? "thinking" : messages.length > 0 && messages[messages.length - 1].role === "assistant" ? "happy" : "idle";

  useEffect(function() {
    if (messagesEndRef.current) messagesEndRef.current.scrollIntoView({behavior: "smooth"});
  }, [messages]);

  function getGreeting() {
    var h = new Date().getHours();
    if (h < 12) return "Good morning! Ready to warm up?";
    if (h < 17) return "Good afternoon! Let's make today count.";
    if (h < 21) return "Good evening! Perfect time for some focused practice.";
    return "Burning the midnight oil? I admire the dedication!";
  }

  function buildContext() {
    var active = auditions.filter(isActive);
    var lines = ["UPCOMING PERFORMANCES:"];
    if (active.length === 0) lines.push("Nothing upcoming.");
    active.forEach(function(a) {
      var d = daysUntil(a.date);
      var t = getType(a);
      lines.push("", "- [" + typeLabel(a) + "] " + a.orchestra + " (" + getShortName(a) + "), " + (a.date ? fmtDate(a.date) + " (" + (d > 0 ? d + " days away" : d === 0 ? "today" : "past") + ")" : "no date set") + ". Status: " + a.status);
      lines.push("  This is " + t.coachFocus + ".");
      if (a.round) lines.push("  " + t.roundLabel + ": " + a.round);
      t.details.forEach(function(f) { if ((a.details || {})[f.key]) lines.push("  " + f.label + ": " + (f.type === "date" ? fmtDate(a.details[f.key]) : a.details[f.key])); });
      var todo = (a.checklist || []).filter(function(c) { return !c.done; }).map(function(c) { return c.label; });
      if (todo.length) lines.push("  Still to do: " + todo.join("; "));
      if (a.notes) lines.push("  Notes: " + a.notes);
      if (a.excerpts && a.excerpts.length > 0) {
        lines.push("  " + t.repLabel + ":");
        a.excerpts.forEach(function(e) {
          var key = normExcerpt(e);
          var rLevel = (readiness || {})[key] || "Not Started";
          lines.push("    · " + excLabel(e) + " — Readiness: " + rLevel);
        });
      }
    });
    var totalMins = practiceLog.reduce(function(s,p){return s + p.minutes}, 0);
    var last7 = practiceLog.filter(function(p) { if (!p.date) return false; var d = new Date(p.date + "T12:00:00"); var now = new Date(); return (now - d) < 7 * 864e5; });
    var last7Mins = last7.reduce(function(s,p){return s + p.minutes}, 0);
    lines.push("", "PRACTICE SUMMARY:", "- Total all time: " + minsToHM(totalMins), "- Last 7 days: " + minsToHM(last7Mins) + " across " + last7.length + " sessions");
    return lines.join("\n");
  }

  async function send(overrideMsg) {
    var msgText = overrideMsg || input.trim();
    if (!msgText || loading) return;
    if (!overrideMsg) setInput("");
    var newMessages = messages.concat([{role: "user", content: msgText}]);
    setMessages(newMessages);
    setLoading(true);
    try {
      var context = buildContext();
      var systemPrompt = "You are the Conductor, a warm, wise, and slightly witty performance coach for musicians. Think of yourself as a favorite teacher who has prepared students for hundreds of auditions, juries, competitions and recitals. You're embedded in Prova, a musician's performance prep app.\n\nHere is the musician's current data:\n\n" + context + "\n\nEach performance is labeled with its kind. Tailor your advice to that kind of performance: preparing a recital is different from an orchestral audition, a jury or a competition. If they are preparing for several kinds at once, help them balance.\n\nYour personality:\n- Warm and encouraging, but honest.\n- Use occasional musical metaphors and humor\n- Be specific: reference their actual repertoire, deadlines, checklist items and notes by name\n- Keep responses concise (2-3 short paragraphs max)\n\nYour expertise:\n1. Synthesize their practice notes and give actionable feedback\n2. Suggest what to focus on based on deadlines and readiness\n3. Give specific technical and musical tips for their repertoire\n4. Help with performance nerves and mental preparation";
      var apiMessages = [{role: "user", content: systemPrompt + "\n\nConversation so far:\n" + newMessages.map(function(m) { return m.role + ": " + m.content; }).join("\n")}];
      if (newMessages.length > 1) {
        apiMessages = [{role: "user", content: systemPrompt + "\n\nPlease respond to the conversation below."}, {role: "assistant", content: "Of course! I'm here and ready to help."}];
        newMessages.forEach(function(m) { apiMessages.push({role: m.role === "user" ? "user" : "assistant", content: m.content}); });
      }
      var resp = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {"Content-Type": "application/json", "x-api-key": API_KEY, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true"},
        body: JSON.stringify({model: "claude-sonnet-4-20250514", max_tokens: 800, messages: apiMessages})
      });
      var data = await resp.json();
      var text = (data.content || []).map(function(b){return b.text || ""}).join("");
      setMessages(function(prev) { return prev.concat([{role: "assistant", content: text}]); });
    } catch(err) {
      console.error("Conductor chat error:", err);
      setMessages(function(prev) { return prev.concat([{role: "assistant", content: "Hmm, I seem to have lost my baton for a moment. Check that your API key is set up and try again!"}]); });
    }
    setLoading(false);
  }

  var quickPrompts = [
    {icon: "🎯", text: "What should I focus on today?"},
    {icon: "📋", text: "Summarize my practice notes"},
    {icon: "🔥", text: "Tips for my most urgent repertoire"},
    {icon: "🧠", text: "Help me with performance nerves"},
  ];

  return (
    <>
      <div className="fixed bottom-5 right-5 z-40 flex flex-col items-center gap-1">
        {!open && !loading && (
          <div className="bg-white border border-gray-200/70 rounded-2xl shadow-sm px-3 py-1.5 shadow-md text-xs text-gray-600 animate-bounce mb-1" style={{animationDuration: "2s", animationIterationCount: 3}}>Need help? 🎶</div>
        )}
        <button onClick={function(){setOpen(!open)}} className={"rounded-full shadow-lg flex items-center justify-center transition-all duration-300 " + (open ? "w-12 h-12 bg-gray-100 hover:bg-gray-200" : "w-16 h-16 bg-gradient-to-br from-indigo-500 to-purple-600 hover:from-indigo-600 hover:to-purple-700")} title="Talk to the Conductor">
          {open ? (<span className="text-gray-500 text-lg">✕</span>) : (<ConductorAvatar mood={mood} size={52} />)}
        </button>
      </div>
      {open && (<div className="fixed inset-0 z-30" onClick={function(){setOpen(false)}} />)}
      {open && (
        <div className="fixed bottom-20 right-5 z-40 w-80 sm:w-96 bg-white border border-gray-200 rounded-2xl shadow-2xl flex flex-col" style={{height: 500, maxHeight: "72vh"}} onClick={function(e){e.stopPropagation()}}>
          <div className="bg-gradient-to-r from-indigo-600 to-purple-600 text-white px-4 py-3 rounded-t-2xl flex items-center gap-3">
            <div className="bg-white bg-opacity-20 rounded-full p-0.5"><ConductorAvatar mood={mood} size={36} /></div>
            <div className="flex-1">
              <div className="font-semibold text-sm">The Conductor</div>
              <div className="text-xs text-indigo-200">{loading ? "Composing a response..." : "Your performance coach"}</div>
            </div>
            {messages.length > 0 && (<button onClick={function(){setMessages([])}} className="text-indigo-200 hover:text-white text-xs px-2 py-1 rounded hover:bg-white hover:bg-opacity-20 transition-colors" title="Start fresh">New chat</button>)}
          </div>
          <div className="flex-1 overflow-y-auto p-3 space-y-3" style={{minHeight: 0}}>
            {messages.length === 0 && (
              <div className="space-y-3">
                <div className="flex gap-2 items-start">
                  <div className="shrink-0 mt-0.5"><ConductorAvatar mood="happy" size={28} /></div>
                  <div className="bg-gradient-to-br from-indigo-50 to-purple-50 rounded-xl rounded-tl-sm px-3 py-2 text-sm text-gray-800">
                    <p className="font-medium">{getGreeting()}</p>
                    <p className="text-xs mt-1 text-gray-500">I know what you're preparing for, your repertoire, and your practice history. Let's make beautiful music! 🎵</p>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-1.5 px-1">
                  {quickPrompts.map(function(q) {
                    return (<button key={q.text} onClick={function(){send(q.text)}} className="flex items-center gap-1.5 text-left text-xs bg-gray-50 hover:bg-indigo-50 text-gray-600 hover:text-indigo-700 rounded-lg px-2.5 py-2 transition-colors border border-gray-100 hover:border-indigo-200"><span>{q.icon}</span><span>{q.text}</span></button>);
                  })}
                </div>
              </div>
            )}
            {messages.map(function(m, i) {
              var isUser = m.role === "user";
              return (
                <div key={i} className={"flex gap-2 " + (isUser ? "justify-end" : "justify-start")}>
                  {!isUser && <div className="shrink-0 mt-0.5"><ConductorAvatar mood="happy" size={24} /></div>}
                  <div className={(isUser ? "bg-indigo-600 text-white rounded-xl rounded-tr-sm" : "bg-gray-50 text-gray-800 border border-gray-100 rounded-xl rounded-tl-sm") + " px-3 py-2 max-w-[80%] text-sm whitespace-pre-wrap"}>{m.content}</div>
                </div>
              );
            })}
            {loading && (
              <div className="flex gap-2 justify-start">
                <div className="shrink-0 mt-0.5"><ConductorAvatar mood="thinking" size={24} /></div>
                <div className="bg-gray-50 border border-gray-100 rounded-xl rounded-tl-sm px-3 py-2 text-sm text-gray-400">
                  <span className="inline-flex gap-1"><span className="animate-bounce" style={{animationDelay: "0ms"}}>♪</span><span className="animate-bounce" style={{animationDelay: "150ms"}}>♫</span><span className="animate-bounce" style={{animationDelay: "300ms"}}>♪</span></span>
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>
          <div className="border-t border-gray-100 p-3">
            <div className="flex gap-2">
              <input className="flex-1 border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300 focus:border-transparent" value={input} onChange={function(e){setInput(e.target.value)}} onKeyDown={function(e){if(e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); }}} placeholder="Ask me anything..." disabled={loading} />
              <button onClick={function(){send()}} disabled={loading || !input.trim()} className="bg-gradient-to-r from-indigo-600 to-purple-600 text-white w-10 h-10 rounded-xl flex items-center justify-center text-sm font-medium hover:from-indigo-700 hover:to-purple-700 transition-colors disabled:opacity-40">↑</button>
            </div>
            {!API_KEY && (<p className="text-xs text-red-400 mt-1.5 text-center">Set VITE_ANTHROPIC_API_KEY to enable the Conductor.</p>)}
          </div>
        </div>
      )}
    </>
  );
}

function ReflectionsTab(props) {
  var auditions = props.auditions;
  var reflections = props.reflections;
  var onSave = props.onSave;

  var completed = auditions.filter(function(a) { return !isActive(a); });
  var upcoming = auditions.filter(isActive);
  function fieldsFor(id) { return reflectionFields(auditions.find(function(a) { return a.id === id; })); }

  var [selectedId, setSelectedId] = useState(null);
  var [editing, setEditing] = useState(null);

  function startReflection(auditionId) {
    var existing = reflections[auditionId] || {};
    setSelectedId(auditionId);
    var draft = {...existing};
    fieldsFor(auditionId).forEach(function(f) { draft[f.key] = existing[f.key] || ""; });
    setEditing(draft);
  }

  function updateField(key, value) { setEditing(function(prev) { return {...prev, [key]: value}; }); }
  function save() { if (!selectedId || !editing) return; onSave(selectedId, editing); setSelectedId(null); setEditing(null); }
  function cancel() { setSelectedId(null); setEditing(null); }
  function hasReflection(id) { var r = reflections[id]; if (!r) return false; return fieldsFor(id).some(function(f) { return r[f.key] && r[f.key].trim(); }); }
  function filledCount(id) { var r = reflections[id]; if (!r) return 0; return fieldsFor(id).filter(function(f) { return r[f.key] && r[f.key].trim(); }).length; }

  if (selectedId && editing) {
    var aud = auditions.find(function(a) { return a.id === selectedId; });
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            {aud && <TypeChip perf={aud} short className="mb-1" />}
            <h3 className="font-semibold text-gray-900">{aud ? aud.orchestra : "Performance"}</h3>
            <p className="text-xs text-gray-400">{aud ? fmtDate(aud.date) : ""}{aud && aud.round ? " · " + aud.round : ""}</p>
          </div>
          <Btn variant="ghost" onClick={cancel} className="text-xs">← Back</Btn>
        </div>
        <div className="space-y-3">
          {fieldsFor(selectedId).map(function(f) {
            return (
              <div key={f.key} className="bg-white border border-gray-200/70 rounded-2xl shadow-sm overflow-hidden">
                <div className="px-4 py-2 bg-gray-50 border-b border-gray-100"><span className="text-sm font-medium text-gray-700">{f.icon} {f.label}</span></div>
                <textarea className="w-full px-4 py-3 text-sm text-gray-800 focus:outline-none resize-none leading-relaxed" rows={3} value={editing[f.key]} onChange={function(e){updateField(f.key, e.target.value)}} placeholder={f.placeholder} />
              </div>
            );
          })}
        </div>
        <div className="flex gap-2 justify-end">
          <Btn variant="secondary" onClick={cancel}>Cancel</Btn>
          <Btn onClick={save}>Save Reflection</Btn>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="text-center py-2"><p className="text-sm text-gray-500">Look back on each performance to learn and improve. The questions fit the kind of performance.</p></div>
      {completed.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-sm font-semibold text-gray-700">Finished</h4>
          {completed.map(function(a) {
            var has = hasReflection(a.id);
            var filled = filledCount(a.id);
            var REFLECTION_FIELDS = reflectionFields(a);
            return (
              <div key={a.id} className="bg-white border border-gray-200/70 rounded-2xl shadow-sm p-4">
                <div className="flex items-start justify-between">
                  <div>
                    <TypeChip perf={a} short />
                    <h3 className="font-medium text-gray-900 mt-1">{a.orchestra} <span className="text-sm font-normal text-gray-400">({getShortName(a)})</span></h3>
                    <p className="text-xs text-gray-400 mt-0.5">{fmtDate(a.date)}{a.round ? " · " + a.round : ""}</p>
                  </div>
                  <Badge perf={a} />
                </div>
                {has && (
                  <div className="mt-2 flex items-center gap-2">
                    <div className="flex-1 bg-gray-100 rounded-full h-1.5"><div className="bg-indigo-500 h-1.5 rounded-full transition-all" style={{width: Math.round((filled / REFLECTION_FIELDS.length) * 100) + "%"}} /></div>
                    <span className="text-xs text-gray-400">{filled}/{REFLECTION_FIELDS.length}</span>
                  </div>
                )}
                {has && (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {REFLECTION_FIELDS.filter(function(f) { return reflections[a.id] && reflections[a.id][f.key] && reflections[a.id][f.key].trim(); }).map(function(f) {
                      return <span key={f.key} className="text-xs bg-indigo-50 text-indigo-600 px-2 py-0.5 rounded-full">{f.icon} {f.label}</span>;
                    })}
                  </div>
                )}
                <div className="mt-3"><Btn variant={has ? "secondary" : "primary"} className="text-xs" onClick={function(){startReflection(a.id)}}>{has ? "Edit Reflection" : "Write Reflection"}</Btn></div>
              </div>
            );
          })}
        </div>
      )}
      {upcoming.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-sm font-semibold text-gray-400">Upcoming: reflect once you've performed</h4>
          {upcoming.map(function(a) {
            return (
              <div key={a.id} className="bg-gray-50 border border-gray-100 rounded-xl p-3 flex items-center justify-between opacity-60">
                <div><span className="text-sm text-gray-500">{getType(a).icon} {a.orchestra}</span><span className="text-xs text-gray-400 ml-2">{fmtDate(a.date)}</span></div>
                <Badge perf={a} />
              </div>
            );
          })}
        </div>
      )}
      {completed.length === 0 && upcoming.length === 0 && (<p className="text-sm text-gray-400 text-center py-8">Nothing here yet. Reflections appear once you've performed.</p>)}
    </div>
  );
}

var INSTRUMENTS = ["Violin","Viola","Cello","Double Bass","Flute","Oboe","Clarinet","Bassoon","Saxophone","French Horn","Trumpet","Trombone","Bass Trombone","Euphonium","Tuba","Percussion","Timpani","Harp","Guitar","Piano","Organ","Voice","Composition","Conducting","Other"];

var COMPOSER_AVATARS = [
  { id: "beethoven", name: "Beethoven", hair: "#5c4033", hairStyle: "wild", skin: "#fcd34d", accent: "#1e1b4b", feature: "scowl" },
  { id: "mozart", name: "Mozart", hair: "#f5f5dc", hairStyle: "powdered", skin: "#fcd34d", accent: "#ec4899", feature: "cheerful" },
  { id: "bach", name: "Bach", hair: "#d4d4d4", hairStyle: "baroque", skin: "#fcd34d", accent: "#1e1b4b", feature: "wise" },
  { id: "brahms", name: "Brahms", hair: "#8b6914", hairStyle: "bushy", skin: "#fcd34d", accent: "#78350f", feature: "beard" },
  { id: "tchaikovsky", name: "Tchaikovsky", hair: "#6b7280", hairStyle: "neat", skin: "#fcd34d", accent: "#1e40af", feature: "moustache" },
  { id: "mahler", name: "Mahler", hair: "#1f2937", hairStyle: "parted", skin: "#fcd34d", accent: "#1e1b4b", feature: "glasses" },
  { id: "debussy", name: "Debussy", hair: "#1f2937", hairStyle: "wavy", skin: "#fcd34d", accent: "#8a2f3a", feature: "dreamy" },
  { id: "dvorak", name: "Dvořák", hair: "#78350f", hairStyle: "curly", skin: "#fcd34d", accent: "#15803d", feature: "beard" },
  { id: "shostakovich", name: "Shostakovich", hair: "#1f2937", hairStyle: "short", skin: "#fcd34d", accent: "#dc2626", feature: "glasses" },
  { id: "stravinsky", name: "Stravinsky", hair: "#9ca3af", hairStyle: "bald", skin: "#fcd34d", accent: "#f59e0b", feature: "sharp" },
  { id: "clara", name: "Clara Schumann", hair: "#5c4033", hairStyle: "updo", skin: "#fcd34d", accent: "#7c3aed", feature: "elegant" },
  { id: "hildegard", name: "Hildegard", hair: "#f5f5dc", hairStyle: "veil", skin: "#fcd34d", accent: "#0ea5e9", feature: "serene" },
];

function ComposerAvatarSVG(props) {
  var c = props.composer;
  var size = props.size || 64;
  if (!c) return (<svg width={size} height={size} viewBox="0 0 100 100"><circle cx="50" cy="50" r="45" fill="#f5e4e3" /><text x="50" y="58" textAnchor="middle" fontSize="30">🎵</text></svg>);

  var hairPaths = {
    wild: <><path d="M20 45 Q15 20 35 15 Q45 5 55 10 Q70 5 80 20 Q90 35 80 45" fill={c.hair} /><path d="M22 40 Q18 25 30 18" stroke={c.hair} strokeWidth="4" fill="none" /><path d="M78 40 Q82 25 70 18" stroke={c.hair} strokeWidth="4" fill="none" /></>,
    powdered: <><ellipse cx="50" cy="30" rx="30" ry="20" fill={c.hair} /><circle cx="25" cy="40" r="8" fill={c.hair} /><circle cx="75" cy="40" r="8" fill={c.hair} /><path d="M30 15 Q50 5 70 15" fill={c.hair} /></>,
    baroque: <><path d="M18 50 Q15 15 50 12 Q85 15 82 50" fill={c.hair} /><ellipse cx="22" cy="48" rx="8" ry="12" fill={c.hair} /><ellipse cx="78" cy="48" rx="8" ry="12" fill={c.hair} /></>,
    bushy: <><path d="M20 45 Q18 20 50 15 Q82 20 80 45" fill={c.hair} /><ellipse cx="20" cy="55" rx="6" ry="10" fill={c.hair} /><ellipse cx="80" cy="55" rx="6" ry="10" fill={c.hair} /></>,
    neat: <><path d="M22 45 Q20 22 50 18 Q80 22 78 45" fill={c.hair} /></>,
    parted: <><path d="M22 45 Q20 20 48 15 L50 15 Q80 20 78 45" fill={c.hair} /><line x1="48" y1="15" x2="45" y2="30" stroke="#111" strokeWidth="1" opacity="0.3" /></>,
    wavy: <><path d="M20 48 Q15 20 50 14 Q85 20 80 48" fill={c.hair} /><path d="M25 35 Q30 25 35 35 Q40 25 45 35" stroke={c.hair} strokeWidth="3" fill="none" /></>,
    curly: <><path d="M20 45 Q18 18 50 13 Q82 18 80 45" fill={c.hair} /><circle cx="28" cy="22" r="5" fill={c.hair} /><circle cx="42" cy="16" r="5" fill={c.hair} /><circle cx="58" cy="16" r="5" fill={c.hair} /><circle cx="72" cy="22" r="5" fill={c.hair} /></>,
    short: <><path d="M25 42 Q23 25 50 20 Q77 25 75 42" fill={c.hair} /></>,
    bald: <><path d="M30 40 Q28 32 50 28 Q72 32 70 40" fill={c.hair} /></>,
    updo: <><path d="M25 45 Q22 20 50 15 Q78 20 75 45" fill={c.hair} /><ellipse cx="50" cy="12" rx="15" ry="10" fill={c.hair} /><circle cx="55" cy="8" r="3" fill={c.accent} /></>,
    veil: <><path d="M18 55 Q15 15 50 10 Q85 15 82 55" fill="#f5e4e3" /><path d="M25 45 Q22 22 50 17 Q78 22 75 45" fill={c.hair} /></>,
  };

  var features = {
    scowl: <><text x="38" y="56" textAnchor="middle" fontSize="8" fill={c.accent}>▼</text><text x="62" y="56" textAnchor="middle" fontSize="8" fill={c.accent}>▼</text><path d="M38 66 Q50 62 62 66" stroke={c.accent} strokeWidth="2" fill="none" /></>,
    cheerful: <><circle cx="38" cy="53" r="3" fill={c.accent} /><circle cx="62" cy="53" r="3" fill={c.accent} /><path d="M38 66 Q50 74 62 66" stroke={c.accent} strokeWidth="2" fill="none" /><circle cx="36" cy="60" r="4" fill="#fca5a5" opacity="0.5" /><circle cx="64" cy="60" r="4" fill="#fca5a5" opacity="0.5" /></>,
    wise: <><circle cx="38" cy="53" r="3" fill={c.accent} /><circle cx="62" cy="53" r="3" fill={c.accent} /><path d="M40 67 Q50 70 60 67" stroke={c.accent} strokeWidth="1.5" fill="none" /></>,
    beard: <><circle cx="38" cy="53" r="3" fill={c.accent} /><circle cx="62" cy="53" r="3" fill={c.accent} /><path d="M35 65 Q50 68 65 65" stroke={c.accent} strokeWidth="1.5" fill="none" /><path d="M32 68 Q50 90 68 68" fill={c.hair} opacity="0.7" /></>,
    moustache: <><circle cx="38" cy="53" r="3" fill={c.accent} /><circle cx="62" cy="53" r="3" fill={c.accent} /><path d="M38 64 Q50 60 62 64" stroke={c.hair} strokeWidth="3" fill="none" /><path d="M42 68 Q50 72 58 68" stroke={c.accent} strokeWidth="1.5" fill="none" /></>,
    glasses: <><circle cx="38" cy="53" r="7" stroke={c.accent} strokeWidth="2" fill="none" /><circle cx="62" cy="53" r="7" stroke={c.accent} strokeWidth="2" fill="none" /><line x1="45" y1="53" x2="55" y2="53" stroke={c.accent} strokeWidth="2" /><circle cx="38" cy="53" r="2.5" fill={c.accent} /><circle cx="62" cy="53" r="2.5" fill={c.accent} /><path d="M40 68 Q50 72 60 68" stroke={c.accent} strokeWidth="1.5" fill="none" /></>,
    dreamy: <><ellipse cx="38" cy="53" rx="4" ry="3" fill={c.accent} /><ellipse cx="62" cy="53" rx="4" ry="3" fill={c.accent} /><path d="M40 67 Q50 72 60 67" stroke={c.accent} strokeWidth="1.5" fill="none" /><circle cx="34" cy="59" r="4" fill="#c4b5fd" opacity="0.4" /><circle cx="66" cy="59" r="4" fill="#c4b5fd" opacity="0.4" /></>,
    sharp: <><line x1="33" y1="50" x2="43" y2="50" stroke={c.accent} strokeWidth="2" /><line x1="57" y1="50" x2="67" y2="50" stroke={c.accent} strokeWidth="2" /><circle cx="38" cy="55" r="2.5" fill={c.accent} /><circle cx="62" cy="55" r="2.5" fill={c.accent} /><path d="M42 67 Q50 70 58 67" stroke={c.accent} strokeWidth="1.5" fill="none" /></>,
    elegant: <><ellipse cx="38" cy="53" rx="3" ry="3.5" fill={c.accent} /><ellipse cx="62" cy="53" rx="3" ry="3.5" fill={c.accent} /><path d="M40 66 Q50 72 60 66" stroke={c.accent} strokeWidth="1.5" fill="none" /><circle cx="35" cy="59" r="4" fill="#fca5a5" opacity="0.4" /><circle cx="65" cy="59" r="4" fill="#fca5a5" opacity="0.4" /></>,
    serene: <><path d="M35 53 Q38 51 41 53" stroke={c.accent} strokeWidth="2" fill="none" /><path d="M59 53 Q62 51 65 53" stroke={c.accent} strokeWidth="2" fill="none" /><path d="M42 67 Q50 71 58 67" stroke={c.accent} strokeWidth="1.5" fill="none" /></>,
  };

  return (
    <svg width={size} height={size} viewBox="0 0 100 100">
      <circle cx="50" cy="50" r="48" fill="#f7f1ea" />
      {hairPaths[c.hairStyle]}
      <ellipse cx="50" cy="55" rx="25" ry="27" fill={c.skin} />
      {features[c.feature]}
      <path d="M35 80 Q50 85 65 80 L70 95 Q50 90 30 95 Z" fill={c.accent} opacity="0.3" />
    </svg>
  );
}

function ProfileTab(props) {
  var profile = props.profile;
  var onSave = props.onSave;

  var [f, setF] = useState({
    firstName: (profile && profile.firstName) || "",
    lastName: (profile && profile.lastName) || "",
    instrument: (profile && profile.instrument) || "",
    birthday: (profile && profile.birthday) || "",
    bio: (profile && profile.bio) || "",
    teacher: (profile && profile.teacher) || "",
    currentEnsemble: (profile && profile.currentEnsemble) || "",
    yearsPlaying: (profile && profile.yearsPlaying) || "",
    avatarId: (profile && profile.avatarId) || "",
  });
  var [saved, setSaved] = useState(false);
  var [showAvatarPicker, setShowAvatarPicker] = useState(false);

  function update(key, val) { setF(function(prev) { return {...prev, [key]: val}; }); setSaved(false); }

  function save() {
    onSave(f);
    setSaved(true);
    setTimeout(function() { setSaved(false); }, 2000);
  }

  var selectedComposer = COMPOSER_AVATARS.find(function(c) { return c.id === f.avatarId; }) || null;

  return (
    <div className="space-y-5">
      <div className="bg-white border border-gray-200/70 rounded-2xl shadow-sm p-5 space-y-4">
        <div className="flex items-center gap-3">
          <button onClick={function(){setShowAvatarPicker(!showAvatarPicker)}} className="shrink-0 group relative" title="Change avatar">
            <div className="w-16 h-16 rounded-full overflow-hidden border-2 border-indigo-200 group-hover:border-indigo-400 transition-colors">
              {selectedComposer ? (<ComposerAvatarSVG composer={selectedComposer} size={64} />) : (<div className="w-full h-full bg-indigo-100 flex items-center justify-center text-2xl">{f.firstName ? f.firstName[0].toUpperCase() : "🎵"}</div>)}
            </div>
            <div className="absolute -bottom-0.5 -right-0.5 w-5 h-5 bg-indigo-600 rounded-full flex items-center justify-center text-white text-xs border-2 border-white">✎</div>
          </button>
          <div>
            <h3 className="font-semibold text-gray-800">Your Profile</h3>
            <p className="text-xs text-gray-400">{selectedComposer ? "Avatar: " + selectedComposer.name : "Click the icon to choose an avatar!"}</p>
          </div>
        </div>
        {showAvatarPicker && (
          <div className="bg-gray-50 border border-gray-200 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold text-gray-700">Choose Your Composer</h4>
              <button onClick={function(){setShowAvatarPicker(false)}} className="text-gray-400 hover:text-gray-600 text-sm">✕</button>
            </div>
            <div className="grid grid-cols-4 sm:grid-cols-6 gap-3">
              {COMPOSER_AVATARS.map(function(c) {
                var isSelected = f.avatarId === c.id;
                return (
                  <button key={c.id} onClick={function(){update("avatarId", c.id); setShowAvatarPicker(false)}} className={"flex flex-col items-center gap-1 p-2 rounded-xl transition-all " + (isSelected ? "bg-indigo-100 border-2 border-indigo-400 scale-105" : "hover:bg-gray-100 border-2 border-transparent")}>
                    <ComposerAvatarSVG composer={c} size={48} />
                    <span className="text-xs text-gray-600 leading-tight text-center">{c.name}</span>
                  </button>
                );
              })}
            </div>
            {f.avatarId && (<button onClick={function(){update("avatarId", "")}} className="text-xs text-gray-400 hover:text-red-500">Remove avatar</button>)}
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Inp label="First Name" value={f.firstName} onChange={function(e){update("firstName", e.target.value)}} placeholder="Natalie" />
          <Inp label="Last Name" value={f.lastName} onChange={function(e){update("lastName", e.target.value)}} placeholder="Smith" />
          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium text-gray-600">Instrument</label>
            <select className="border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-800 transition-shadow focus:outline-none focus:border-indigo-300 focus:ring-4 focus:ring-indigo-100 bg-white" value={f.instrument} onChange={function(e){update("instrument", e.target.value)}}>
              <option value="">Select...</option>
              {INSTRUMENTS.map(function(inst) { return <option key={inst} value={inst}>{inst}</option>; })}
            </select>
          </div>
          <Inp label="Birthday" type="date" value={f.birthday} onChange={function(e){update("birthday", e.target.value)}} />
          <Inp label="Teacher / Mentor" value={f.teacher} onChange={function(e){update("teacher", e.target.value)}} placeholder="Prof. Johnson" />
          <Inp label="School / Ensemble" value={f.currentEnsemble} onChange={function(e){update("currentEnsemble", e.target.value)}} placeholder="State University, City Symphony" />
          <Inp label="Years Playing" type="number" value={f.yearsPlaying} onChange={function(e){update("yearsPlaying", e.target.value)}} placeholder="12" />
        </div>
        <div className="flex flex-col gap-1">
          <label className="text-xs font-medium text-gray-600">About / Goals</label>
          <textarea className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300 resize-none leading-relaxed" rows={3} value={f.bio} onChange={function(e){update("bio", e.target.value)}} placeholder="Your musical goals, what you're working toward..." />
        </div>
        <div className="flex items-center gap-3">
          <Btn onClick={save}>Save Profile</Btn>
          {saved && <span className="text-sm text-green-600 font-medium">Saved!</span>}
        </div>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════
// ═══ FRIENDS TAB ═════════════════════════════════════
// ══════════════════════════════════════════════════════

var QUICK_ENCOURAGEMENTS = [
  "You've got this! 🎵",
  "Break a leg! 🍀",
  "Rooting for you! 💪",
  "Go nail it! 🔥",
  "Sending good vibes! ✨",
  "You're ready! 🎶",
  "Proud of your work! 👏",
  "Brava/Bravo! 🎉",
];

function FriendsTab(props) {
  var userId = props.userId;
  var userEmail = props.userEmail;
  var userSettings = props.userSettings;

  var [subTab, setSubTab] = useState("feed"); // feed | friends | messages
  var [friendships, setFriendships] = useState([]);
  var [friendProfiles, setFriendProfiles] = useState({});
  var [activityFeed, setActivityFeed] = useState([]);
  var [encouragements, setEncouragements] = useState([]);
  var [myProfile, setMyProfile] = useState(null);
  var [loadingFriends, setLoadingFriends] = useState(true);

  // Add friend
  var [searchMode, setSearchMode] = useState("email"); // email | code
  var [searchInput, setSearchInput] = useState("");
  var [searchResult, setSearchResult] = useState(null);
  var [searchError, setSearchError] = useState("");
  var [searchLoading, setSearchLoading] = useState(false);
  var [sendingRequest, setSendingRequest] = useState(false);

  // Encouragement compose
  var [composeFor, setComposeFor] = useState(null); // friend userId
  var [composeMsg, setComposeMsg] = useState("");

  // Load all friends data
  useEffect(function() {
    var cancelled = false;
    async function load() {
      try {
        var [ships, feed, msgs, prof] = await Promise.all([
          fetchFriendships(),
          fetchActivityFeed(50),
          fetchMyEncouragements(),
          fetchMyProfile(),
        ]);
        if (cancelled) return;
        setFriendships(ships);
        setActivityFeed(feed);
        setEncouragements(msgs);
        setMyProfile(prof);

        // Get all unique friend user IDs
        var friendIds = [];
        ships.forEach(function(s) {
          var fid = s.requester_id === userId ? s.recipient_id : s.requester_id;
          if (friendIds.indexOf(fid) < 0) friendIds.push(fid);
        });
        // Also get IDs from activity feed
        feed.forEach(function(a) {
          if (a.user_id !== userId && friendIds.indexOf(a.user_id) < 0) friendIds.push(a.user_id);
        });
        // Fetch profiles
        if (friendIds.length > 0) {
          var profiles = await fetchFriendProfiles(friendIds);
          var map = {};
          profiles.forEach(function(p) { map[p.id] = p; });
          if (!cancelled) setFriendProfiles(map);
        }
      } catch(err) {
        console.error("Friends load error:", err);
      }
      if (!cancelled) setLoadingFriends(false);
    }
    load();
    return function() { cancelled = true; };
  }, [userId]);

  var acceptedFriends = useMemo(function() {
    return friendships.filter(function(s) { return s.status === "accepted"; });
  }, [friendships]);

  var pendingReceived = useMemo(function() {
    return friendships.filter(function(s) { return s.status === "pending" && s.recipient_id === userId; });
  }, [friendships, userId]);

  var pendingSent = useMemo(function() {
    return friendships.filter(function(s) { return s.status === "pending" && s.requester_id === userId; });
  }, [friendships, userId]);

  var unreadCount = useMemo(function() {
    return encouragements.filter(function(e) { return e.to_id === userId && !e.read; }).length;
  }, [encouragements, userId]);

  function getFriendName(uid) {
    var p = friendProfiles[uid];
    if (p && p.display_name) return p.display_name;
    if (p && p.email) return p.email.split("@")[0];
    return "Friend";
  }

  function getFriendAvatarId(uid) {
    var p = friendProfiles[uid];
    return p ? p.avatar_id : null;
  }

  function getMyName() {
    var prof = userSettings && userSettings.profile;
    if (prof && prof.firstName) return prof.firstName;
    return userEmail ? userEmail.split("@")[0] : "You";
  }

  // Search for friend
  async function doSearch() {
    if (!searchInput.trim()) return;
    setSearchLoading(true);
    setSearchError("");
    setSearchResult(null);
    try {
      var result;
      if (searchMode === "email") {
        result = await searchUserByEmail(searchInput.trim());
      } else {
        result = await searchUserByInviteCode(searchInput.trim());
      }
      if (!result) {
        setSearchError(searchMode === "email" ? "No user found with that email." : "No user found with that invite code.");
      } else if (result.id === userId) {
        setSearchError("That's you!");
      } else {
        setSearchResult(result);
      }
    } catch(err) {
      setSearchError("Search failed. Try again.");
    }
    setSearchLoading(false);
  }

  async function doSendRequest(recipientId) {
    setSendingRequest(true);
    try {
      await sendFriendRequest(userId, recipientId);
      // Refresh friendships
      var ships = await fetchFriendships();
      setFriendships(ships);
      setSearchResult(null);
      setSearchInput("");
    } catch(err) {
      setSearchError(err.message || "Could not send request.");
    }
    setSendingRequest(false);
  }

  async function doRespond(friendshipId, accept) {
    try {
      await respondToFriendRequest(friendshipId, accept);
      var ships = await fetchFriendships();
      setFriendships(ships);
      // Refresh profiles
      var friendIds = [];
      ships.forEach(function(s) {
        var fid = s.requester_id === userId ? s.recipient_id : s.requester_id;
        if (friendIds.indexOf(fid) < 0) friendIds.push(fid);
      });
      if (friendIds.length > 0) {
        var profiles = await fetchFriendProfiles(friendIds);
        var map = {};
        profiles.forEach(function(p) { map[p.id] = p; });
        setFriendProfiles(map);
      }
    } catch(err) {
      console.error("Respond error:", err);
    }
  }

  async function doRemoveFriend(friendshipId) {
    if (!confirm("Remove this friend?")) return;
    try {
      await removeFriendship(friendshipId);
      var ships = await fetchFriendships();
      setFriendships(ships);
    } catch(err) {
      console.error("Remove friend error:", err);
    }
  }

  async function doSendEncouragement() {
    if (!composeFor || !composeMsg.trim()) return;
    try {
      await sendEncouragement(userId, composeFor, composeMsg.trim(), null);
      var msgs = await fetchMyEncouragements();
      setEncouragements(msgs);
      setComposeFor(null);
      setComposeMsg("");
    } catch(err) {
      console.error("Send encouragement error:", err);
    }
  }

  async function doMarkRead(id) {
    try {
      await markEncouragementRead(id);
      setEncouragements(function(prev) {
        return prev.map(function(e) { return e.id === id ? {...e, read: true} : e; });
      });
    } catch(err) {
      console.error("Mark read error:", err);
    }
  }

  async function doMarkAllRead() {
    try {
      await markAllEncouragmentsRead(userId);
      setEncouragements(function(prev) {
        return prev.map(function(e) { return e.to_id === userId ? {...e, read: true} : e; });
      });
    } catch(err) {
      console.error(err);
    }
  }

  // Activity feed event icons
  function eventIcon(type) {
    var icons = {
      practice: "🎻",
      audition_added: "📋",
      audition_status: "🔄",
      milestone_complete: "🎯",
      reflection: "📝",
      joined: "👋",
    };
    return icons[type] || "📌";
  }

  function eventText(evt) {
    var d = evt.event_data || {};
    var name = evt.user_id === userId ? "You" : getFriendName(evt.user_id);
    switch(evt.event_type) {
      case "practice":
        return name + " practiced " + (d.label || "something") + " for " + minsToHM(d.minutes || 0);
      case "audition_added":
        return name + " added " + (d.typeLabel ? "a new " + d.typeLabel.toLowerCase() : "an audition") + ": " + (d.orchestra || "");
      case "audition_status":
        return name + "'s " + (d.orchestra || "performance") + " is now: " + (d.status || "");
      case "milestone_complete":
        return name + " completed a milestone: " + (d.label || "");
      case "reflection":
        return name + " wrote a reflection for " + (d.orchestra || "a performance");
      case "joined":
        return name + " joined Prova!";
      default:
        return name + " did something";
    }
  }

  if (loadingFriends) {
    return <p className="text-sm text-gray-400 text-center py-8">Loading friends...</p>;
  }

  return (
    <div className="space-y-4">
      {/* Sub-tab navigation */}
      <div className="flex gap-1 bg-gray-100 rounded-lg p-1">
        {[["feed", "Activity Feed"], ["friends", "Friends (" + acceptedFriends.length + ")"], ["messages", "Messages" + (unreadCount > 0 ? " (" + unreadCount + ")" : "")]].map(function(item) {
          return (
            <button key={item[0]} onClick={function(){setSubTab(item[0])}} className={"flex-1 text-sm font-medium py-2 px-3 rounded-md transition-colors " + (subTab === item[0] ? "bg-white text-indigo-700 shadow-sm" : "text-gray-500 hover:text-gray-700")}>
              {item[1]}
            </button>
          );
        })}
      </div>

      {/* ─── ACTIVITY FEED ─── */}
      {subTab === "feed" && (
        <div className="space-y-3">
          {activityFeed.length === 0 ? (
            <div className="text-center py-8">
              <p className="text-4xl mb-2">🎶</p>
              <p className="text-sm text-gray-500">No activity yet! Add some friends to see what everyone's working on.</p>
            </div>
          ) : (
            activityFeed.map(function(evt) {
              var isMe = evt.user_id === userId;
              var avatarId = isMe ? (userSettings && userSettings.profile && userSettings.profile.avatarId) : getFriendAvatarId(evt.user_id);
              var comp = avatarId ? COMPOSER_AVATARS.find(function(c) { return c.id === avatarId; }) : null;
              return (
                <div key={evt.id} className="bg-white border border-gray-200 rounded-lg p-3 flex items-start gap-3">
                  <div className="shrink-0 w-8 h-8 rounded-full overflow-hidden bg-indigo-100 flex items-center justify-center">
                    {comp ? <ComposerAvatarSVG composer={comp} size={32} /> : <span className="text-sm">{eventIcon(evt.event_type)}</span>}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-gray-800">{eventText(evt)}</p>
                    <p className="text-xs text-gray-400 mt-0.5">{timeAgo(evt.created_at)}</p>
                  </div>
                  {!isMe && (
                    <button onClick={function(){setComposeFor(evt.user_id); setSubTab("messages")}} className="text-xs text-indigo-500 hover:text-indigo-700 shrink-0" title="Send encouragement">
                      💬
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* ─── FRIENDS LIST ─── */}
      {subTab === "friends" && (
        <div className="space-y-4">
          {/* Your invite code */}
          {myProfile && myProfile.invite_code && (
            <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-4">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-sm font-semibold text-indigo-800">Your Invite Code</h4>
                  <p className="text-xs text-indigo-600 mt-0.5">Share this code with friends so they can add you!</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="bg-white border border-indigo-300 rounded-lg px-3 py-1.5 text-lg font-mono font-bold text-indigo-700 tracking-wider">{myProfile.invite_code}</span>
                  <button
                    onClick={function() {
                      navigator.clipboard.writeText(myProfile.invite_code);
                    }}
                    className="text-xs bg-indigo-600 text-white px-3 py-1.5 rounded-lg hover:bg-indigo-700"
                  >
                    Copy
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Add friend */}
          <div className="bg-white border border-gray-200/70 rounded-2xl shadow-sm p-4 space-y-3">
            <h4 className="text-sm font-semibold text-gray-800">Add a Friend</h4>
            <div className="flex gap-2">
              <button onClick={function(){setSearchMode("email"); setSearchResult(null); setSearchError("")}} className={"text-xs px-3 py-1.5 rounded-lg " + (searchMode === "email" ? "bg-indigo-100 text-indigo-700 font-medium" : "bg-gray-100 text-gray-500")}>
                By Email
              </button>
              <button onClick={function(){setSearchMode("code"); setSearchResult(null); setSearchError("")}} className={"text-xs px-3 py-1.5 rounded-lg " + (searchMode === "code" ? "bg-indigo-100 text-indigo-700 font-medium" : "bg-gray-100 text-gray-500")}>
                By Invite Code
              </button>
            </div>
            <div className="flex gap-2">
              <input
                className="flex-1 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300"
                placeholder={searchMode === "email" ? "friend@email.com" : "Enter invite code"}
                value={searchInput}
                onChange={function(e){setSearchInput(e.target.value)}}
                onKeyDown={function(e){if(e.key === "Enter") doSearch()}}
              />
              <Btn onClick={doSearch} disabled={searchLoading || !searchInput.trim()}>
                {searchLoading ? "..." : "Search"}
              </Btn>
            </div>
            {searchError && <p className="text-xs text-red-500">{searchError}</p>}
            {searchResult && (
              <div className="bg-gray-50 border border-gray-200 rounded-lg p-3 flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-gray-800">{searchResult.display_name || searchResult.email}</p>
                  {searchResult.instrument && <p className="text-xs text-gray-400">{searchResult.instrument}</p>}
                </div>
                <Btn onClick={function(){doSendRequest(searchResult.id)}} disabled={sendingRequest} className="text-xs">
                  {sendingRequest ? "Sending..." : "Send Request"}
                </Btn>
              </div>
            )}
          </div>

          {/* Pending received */}
          {pendingReceived.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-sm font-semibold text-amber-700">📬 Friend Requests ({pendingReceived.length})</h4>
              {pendingReceived.map(function(s) {
                var fromId = s.requester_id;
                return (
                  <div key={s.id} className="bg-amber-50 border border-amber-200 rounded-lg p-3 flex items-center justify-between">
                    <div>
                      <p className="text-sm font-medium text-gray-800">{getFriendName(fromId)}</p>
                      <p className="text-xs text-gray-400">{timeAgo(s.created_at)}</p>
                    </div>
                    <div className="flex gap-2">
                      <button onClick={function(){doRespond(s.id, true)}} className="text-xs bg-green-600 text-white px-3 py-1.5 rounded-lg hover:bg-green-700">Accept</button>
                      <button onClick={function(){doRespond(s.id, false)}} className="text-xs bg-gray-200 text-gray-600 px-3 py-1.5 rounded-lg hover:bg-gray-300">Decline</button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Pending sent */}
          {pendingSent.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-sm font-semibold text-gray-500">⏳ Pending Requests</h4>
              {pendingSent.map(function(s) {
                var toId = s.recipient_id;
                return (
                  <div key={s.id} className="bg-gray-50 border border-gray-200 rounded-lg p-3 flex items-center justify-between opacity-70">
                    <div>
                      <p className="text-sm text-gray-600">{getFriendName(toId)}</p>
                      <p className="text-xs text-gray-400">Sent {timeAgo(s.created_at)}</p>
                    </div>
                    <span className="text-xs text-gray-400 italic">Waiting...</span>
                  </div>
                );
              })}
            </div>
          )}

          {/* Accepted friends */}
          <div className="space-y-2">
            <h4 className="text-sm font-semibold text-gray-700">🎵 Your Friends ({acceptedFriends.length})</h4>
            {acceptedFriends.length === 0 ? (
              <p className="text-sm text-gray-400 text-center py-4">No friends yet! Search above to add someone.</p>
            ) : (
              acceptedFriends.map(function(s) {
                var fid = s.requester_id === userId ? s.recipient_id : s.requester_id;
                var profile = friendProfiles[fid];
                var avatarId = profile && profile.avatar_id;
                var comp = avatarId ? COMPOSER_AVATARS.find(function(c) { return c.id === avatarId; }) : null;
                return (
                  <div key={s.id} className="bg-white border border-gray-200/70 rounded-2xl shadow-sm p-4 flex items-center gap-3">
                    <div className="shrink-0 w-12 h-12 rounded-full overflow-hidden bg-indigo-100 flex items-center justify-center">
                      {comp ? <ComposerAvatarSVG composer={comp} size={48} /> : <span className="text-xl">🎵</span>}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-gray-900">{getFriendName(fid)}</p>
                      {profile && profile.instrument && <p className="text-xs text-gray-400">{profile.instrument}</p>}
                      {profile && profile.email && <p className="text-xs text-gray-300">{profile.email}</p>}
                    </div>
                    <div className="flex gap-2 shrink-0">
                      <button onClick={function(){setComposeFor(fid); setSubTab("messages")}} className="text-xs bg-indigo-50 text-indigo-600 px-3 py-1.5 rounded-lg hover:bg-indigo-100" title="Send encouragement">
                        💬 Encourage
                      </button>
                      <button onClick={function(){doRemoveFriend(s.id)}} className="text-xs text-gray-300 hover:text-red-400" title="Remove friend">
                        ✕
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* ─── MESSAGES ─── */}
      {subTab === "messages" && (
        <div className="space-y-4">
          {/* Compose */}
          <div className="bg-white border border-gray-200/70 rounded-2xl shadow-sm p-4 space-y-3">
            <h4 className="text-sm font-semibold text-gray-800">💬 Send Encouragement</h4>
            {acceptedFriends.length === 0 ? (
              <p className="text-sm text-gray-400">Add friends first to send encouragement!</p>
            ) : (
              <>
                <div className="flex flex-col gap-1">
                  <label className="text-xs font-medium text-gray-600">To</label>
                  <select
                    className="border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white"
                    value={composeFor || ""}
                    onChange={function(e){setComposeFor(e.target.value || null)}}
                  >
                    <option value="">Select a friend...</option>
                    {acceptedFriends.map(function(s) {
                      var fid = s.requester_id === userId ? s.recipient_id : s.requester_id;
                      return <option key={fid} value={fid}>{getFriendName(fid)}</option>;
                    })}
                  </select>
                </div>
                {/* Quick messages */}
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_ENCOURAGEMENTS.map(function(q) {
                    return (
                      <button key={q} onClick={function(){setComposeMsg(q)}} className={"text-xs px-2.5 py-1.5 rounded-full border transition-colors " + (composeMsg === q ? "bg-indigo-100 border-indigo-300 text-indigo-700" : "bg-gray-50 border-gray-200 text-gray-500 hover:bg-gray-100")}>
                        {q}
                      </button>
                    );
                  })}
                </div>
                <div className="flex gap-2">
                  <input
                    className="flex-1 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300"
                    placeholder="Or write your own..."
                    value={composeMsg}
                    onChange={function(e){setComposeMsg(e.target.value)}}
                    onKeyDown={function(e){if(e.key === "Enter") doSendEncouragement()}}
                  />
                  <Btn onClick={doSendEncouragement} disabled={!composeFor || !composeMsg.trim()}>Send</Btn>
                </div>
              </>
            )}
          </div>

          {/* Received messages */}
          {(function() {
            var received = encouragements.filter(function(e) { return e.to_id === userId; });
            var sent = encouragements.filter(function(e) { return e.from_id === userId; });

            return (
              <>
                {received.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <h4 className="text-sm font-semibold text-gray-700">📨 Received</h4>
                      {unreadCount > 0 && (
                        <button onClick={doMarkAllRead} className="text-xs text-indigo-500 hover:text-indigo-700 font-medium">
                          Mark all read
                        </button>
                      )}
                    </div>
                    {received.map(function(e) {
                      var fromAvatarId = getFriendAvatarId(e.from_id);
                      var comp = fromAvatarId ? COMPOSER_AVATARS.find(function(c) { return c.id === fromAvatarId; }) : null;
                      return (
                        <div key={e.id} className={"border rounded-lg p-3 flex items-start gap-3 " + (e.read ? "bg-white border-gray-200" : "bg-indigo-50 border-indigo-200")} onClick={function(){if(!e.read) doMarkRead(e.id)}}>
                          <div className="shrink-0 w-8 h-8 rounded-full overflow-hidden bg-indigo-100 flex items-center justify-center">
                            {comp ? <ComposerAvatarSVG composer={comp} size={32} /> : <span className="text-sm">💬</span>}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-medium text-gray-800">{getFriendName(e.from_id)}</span>
                              {!e.read && <span className="w-2 h-2 bg-indigo-500 rounded-full" />}
                            </div>
                            <p className="text-sm text-gray-700 mt-0.5">{e.message}</p>
                            <p className="text-xs text-gray-400 mt-1">{timeAgo(e.created_at)}</p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {sent.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-sm font-semibold text-gray-500">📤 Sent</h4>
                    {sent.map(function(e) {
                      return (
                        <div key={e.id} className="bg-gray-50 border border-gray-100 rounded-lg p-3 flex items-start gap-3 opacity-70">
                          <div className="shrink-0 w-8 h-8 rounded-full bg-gray-200 flex items-center justify-center text-sm">📤</div>
                          <div className="flex-1 min-w-0">
                            <span className="text-sm text-gray-600">To {getFriendName(e.to_id)}</span>
                            <p className="text-sm text-gray-500 mt-0.5">{e.message}</p>
                            <p className="text-xs text-gray-400 mt-1">{timeAgo(e.created_at)}</p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {received.length === 0 && sent.length === 0 && (
                  <div className="text-center py-6">
                    <p className="text-3xl mb-2">💌</p>
                    <p className="text-sm text-gray-400">No messages yet! Send encouragement to a friend above.</p>
                  </div>
                )}
              </>
            );
          })()}
        </div>
      )}
    </div>
  );
}

// ══════════════════════════════════════════════════════

function exportCSV(data) {
  var rows = [["Type","Name","Short Name","Date","Location","Status","Round","Notes","Repertoire","Details","Checklist"]];
  data.auditions.forEach(function(a) {
    var ex = (a.excerpts || []).map(function(e){return e.structured ? e.piece+"|"+e.movement+"|"+e.measures : e.freeText}).join("; ");
    var t = getType(a);
    var det = t.details.filter(function(f){return (a.details || {})[f.key]}).map(function(f){return f.label + ": " + a.details[f.key]}).join("; ");
    var chk = (a.checklist || []).map(function(c){return (c.done ? "[x] " : "[ ] ") + c.label}).join("; ");
    rows.push([typeLabel(a), a.orchestra, getShortName(a), a.date, a.location, a.status, a.round, a.notes, ex, det, chk]);
  });
  var csv = rows.map(function(r){return r.map(function(c){return '"' + (c||"").replace(/"/g,'""') + '"'}).join(",")}).join("\n");
  var blob = new Blob([csv], {type:"text/csv"});
  var url = URL.createObjectURL(blob);
  var link = document.createElement("a");
  link.href = url;
  link.download = "prova-performances.csv";
  link.click();
  URL.revokeObjectURL(url);
}

export default function App(props) {
  var session = props.session;
  var userId = session.user.id;

  var [data, setData] = useState(makeDefault());
  var [tab, setTab] = useState("performances");
  var [perfFilter, setPerfFilter] = useState("all");
  var settingsRef = useRef(null);
  var [editing, setEditing] = useState(null);
  var [loading, setLoading] = useState(true);
  var [conductorMessages, setConductorMessages] = useState([]);
  var [showPast, setShowPast] = useState(false);

  var QUOTES = [
    "I'm not a genius. I'm just a tremendous bundle of experience. — R. Buckminster Fuller",
    "Simplicity is the final achievement. — Frédéric Chopin",
    "Music is enough for a lifetime, but a lifetime is not enough for music. — Sergei Rachmaninoff",
    "The music is not in the notes, but in the silence between. — Wolfgang Amadeus Mozart",
    "Without craftsmanship, inspiration is a mere reed shaken in the wind. — Johannes Brahms",
    "I never practice; I always play. — Wanda Landowska",
    "To play a wrong note is insignificant; to play without passion is inexcusable. — Ludwig van Beethoven",
    "There are no mistakes, only opportunities. — Tina Fey",
    "I was obliged to be industrious. Whoever is equally industrious will succeed equally well. — J.S. Bach",
    "You have to practice to be the person you want to be on stage. — Renée Fleming",
    "The most perfect technique is that which is not noticed at all. — Pablo Casals",
    "If I don't practice one day, I know it; two days, the critics know it; three days, the public knows it. — Jascha Heifetz",
    "I tell my students, 'You have to love to practice, or practice to love.' — Itzhak Perlman",
    "Music can change the world because it can change people. — Bono",
    "An artist must be free to choose what he does, certainly, but he must also never be afraid to do what he might choose. — Langston Hughes",
    "Where there is devotion, there is always great music. — Nadia Boulanger",
    "Do not fear mistakes. There are none. — Miles Davis",
    "Art is not what you see, but what you make others see. — Edgar Degas",
    "Every day do something that will inch you closer to a better tomorrow. — Doug Firebaugh",
    "You can't just play a piece. You have to become the piece. — Jacqueline du Pré",
    "The only way to do it is to do it. — Merce Cunningham",
    "Music is your own experience, your thoughts, your wisdom. — Charlie Parker",
    "Study the masters. And then leave them behind. — Gustav Mahler",
    "Great moments are born from great opportunity. — Herb Brooks",
    "I am not afraid of storms, for I am learning how to sail my ship. — Louisa May Alcott",
  ];
  var dailyQuote = useMemo(function() {
    return QUOTES[Math.floor(Math.random() * QUOTES.length)];
  }, []);

  // Load all data from Supabase on mount
  useEffect(function() {
    var cancelled = false;
    async function load() {
      try {
        var [auditions, practiceLog, readiness, settings] = await Promise.all([
          fetchAuditions(),
          fetchPracticeLog(),
          fetchReadiness(),
          fetchSettings(),
        ]);

        // Auto-migrate from localStorage if Supabase is empty
        var localRaw = null;
        try { localRaw = localStorage.getItem(SK); } catch(e) {}
        var localData = localRaw ? JSON.parse(localRaw) : null;

        if (auditions.length === 0 && localData && localData.auditions && localData.auditions.length > 0) {
          console.log("Migrating localStorage data to Supabase...");
          for (var i = 0; i < localData.auditions.length; i++) {
            var a = localData.auditions[i];
            if (!a.shortName) a.shortName = a.shortName || autoAbbrev(a.orchestra);
            await upsertAudition(userId, a);
          }
          if (localData.practiceLog) {
            for (var j = 0; j < localData.practiceLog.length; j++) {
              await insertPractice(userId, localData.practiceLog[j]);
            }
          }
          if (localData.readiness) {
            var keys = Object.keys(localData.readiness);
            for (var k = 0; k < keys.length; k++) {
              await upsertReadiness(userId, keys[k], localData.readiness[keys[k]]);
            }
          }
          if (localData.settings) {
            await upsertSettings(userId, localData.settings);
          }
          try { localStorage.setItem(SK + "-migrated", "true"); } catch(e) {}
          console.log("Migration complete!");
          var fresh = await Promise.all([fetchAuditions(), fetchPracticeLog(), fetchReadiness(), fetchSettings()]);
          auditions = fresh[0]; practiceLog = fresh[1]; readiness = fresh[2]; settings = fresh[3];
        }

        // Type, own label, outcome, details and checklist for each performance
        // live in settings.performanceMeta (the auditions table predates types).
        var metaMap = (settings && settings.performanceMeta) || {};
        auditions = auditions.map(function(a) { return applyMeta(a, metaMap[a.id]); });

        if (!cancelled) {
          settingsRef.current = settings || JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
          setData({
            auditions: auditions,
            practiceLog: practiceLog,
            readiness: readiness,
            settings: settings || JSON.parse(JSON.stringify(DEFAULT_SETTINGS)),
          });
          setLoading(false);
        }

        // Sync profile display_name and avatar_id to profiles table for friends feature
        if (settings && settings.profile) {
          var prof = settings.profile;
          var displayName = (prof.firstName || "") + (prof.lastName ? " " + prof.lastName : "");
          if (displayName.trim()) {
            updateMyProfile(userId, {
              display_name: displayName.trim(),
              avatar_id: prof.avatarId || "",
              instrument: prof.instrument || "",
            }).catch(function(e) { console.log("Profile sync note:", e.message); });
          }
        }
      } catch(err) {
        console.error("Failed to load data:", err);
        if (!cancelled) setLoading(false);
      }
    }
    load();
    // Register service worker for push notifications
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(function(err) {
        console.log("SW registration skipped:", err.message);
      });
    }
    return function() { cancelled = true; };
  }, []);

  // Apply a change to the latest settings (not a stale render's copy) and save.
  async function patchSettings(fn) {
    var next = fn(settingsRef.current || data.settings || DEFAULT_SETTINGS);
    settingsRef.current = next;
    setData(function(prev) { return {...prev, settings: next}; });
    await upsertSettings(userId, next);
    return next;
  }

  async function saveAudition(a, opts) {
    opts = opts || {};
    try {
      a = {...a, type: normalizeTypeId(a.type)};
      var prev = data.auditions.find(function(x){return x.id === a.id});
      var isNew = !prev;
      // The table's status column only knows the original four statuses.
      await upsertAudition(userId, {...a, status: baseStatus(a)});
      setData(function(d) {
        var exists = d.auditions.some(function(x){return x.id === a.id});
        return {...d, auditions: exists ? d.auditions.map(function(x){return x.id === a.id ? a : x}) : d.auditions.concat([a])};
      });
      if (!opts.quiet) setEditing(null);

      var seeded = opts.seedMilestones ? milestonesFromTemplate(a, settingsRef.current || {}) : [];
      await patchSettings(function(s) {
        var next = {...s, performanceMeta: {...(s.performanceMeta || {}), [a.id]: {type: a.type, customLabel: a.customLabel || "", status: a.status, details: a.details || {}, checklist: a.checklist || []}}};
        if (seeded.length) next.milestonesList = (s.milestonesList || []).concat(seeded);
        return next;
      });

      // Log activity
      if (isNew) {
        logActivity(userId, "audition_added", {orchestra: a.orchestra, shortName: getShortName(a), typeLabel: typeLabel(a)});
      } else if (prev.status !== a.status) {
        logActivity(userId, "audition_status", {orchestra: a.orchestra, status: a.status, shortName: getShortName(a), typeLabel: typeLabel(a)});
      }
    } catch(err) {
      console.error("Save performance error:", err);
      alert("Couldn't save. Please try again.");
    }
  }

  async function deleteAudition(id) {
    try {
      await deleteAuditionDB(id);
      // Only delete practice logs whose excerpt doesn't appear on any other audition
      var deletingAud = data.auditions.find(function(a){return a.id === id});
      var otherAuds = data.auditions.filter(function(a){return a.id !== id});
      var otherNormKeys = {};
      otherAuds.forEach(function(a) {
        (a.excerpts || []).forEach(function(e) { otherNormKeys[normExcerpt(e)] = true; });
      });
      var relatedLogs = data.practiceLog.filter(function(p) {
        if (p.auditionId !== id) return false;
        if (deletingAud) {
          var ex = deletingAud.excerpts.find(function(e){return e.id === p.excerptId});
          if (ex && otherNormKeys[normExcerpt(ex)]) return false;
        }
        return true;
      });
      for (var i = 0; i < relatedLogs.length; i++) {
        await deletePracticeDB(relatedLogs[i].id);
      }
      var deleteIds = {};
      relatedLogs.forEach(function(p) { deleteIds[p.id] = true; });
      setData(function(prev) {
        return {
          ...prev,
          auditions: prev.auditions.filter(function(a){return a.id !== id}),
          practiceLog: prev.practiceLog.filter(function(p){return !deleteIds[p.id]}),
        };
      });
      await patchSettings(function(s) {
        var meta = {...(s.performanceMeta || {})};
        delete meta[id];
        return {...s, performanceMeta: meta};
      });
    } catch(err) {
      console.error("Delete audition error:", err);
    }
  }

  async function addPractice(entry) {
    try {
      await insertPractice(userId, entry);
      setData(function(prev) { return {...prev, practiceLog: [entry, ...prev.practiceLog]}; });
      // Log activity
      logActivity(userId, "practice", {label: entry.label, orchestra: entry.short || entry.orchestra, minutes: entry.minutes});
    } catch(err) {
      console.error("Add practice error:", err);
    }
  }

  async function deletePractice(id) {
    try {
      await deletePracticeDB(id);
      setData(function(prev) { return {...prev, practiceLog: prev.practiceLog.filter(function(p){return p.id !== id})}; });
    } catch(err) {
      console.error("Delete practice error:", err);
    }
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
    } catch(err) {
      console.error("Update practice error:", err);
    }
  }

  async function setReadinessLevel(key, level) {
    try {
      await upsertReadiness(userId, key, level);
      setData(function(prev) { return {...prev, readiness: {...(prev.readiness || {}), [key]: level}}; });
    } catch(err) {
      console.error("Set readiness error:", err);
    }
  }

  async function updateSettings(s) {
    try {
      // Keep fields other screens own (performance details, milestones) from being
      // overwritten by a screen that loaded an older copy.
      await patchSettings(function(cur) { return {...cur, ...s, performanceMeta: cur.performanceMeta, milestonesList: cur.milestonesList, reflections: cur.reflections}; });
    } catch(err) {
      console.error("Update settings error:", err);
    }
  }

  async function saveReflection(auditionId, reflection) {
    try {
      await patchSettings(function(s) { return {...s, reflections: {...(s.reflections || {}), [auditionId]: reflection}}; });
    } catch(err) { console.error("Save reflection error:", err); }
    // Log activity
    var aud = data.auditions.find(function(a){return a.id === auditionId});
    logActivity(userId, "reflection", {orchestra: aud ? aud.orchestra : "", shortName: aud ? getShortName(aud) : ""});
  }

  async function saveMilestonesList(milestones) {
    try {
      await patchSettings(function(s) { return {...s, milestonesList: milestones}; });
    } catch(err) { console.error("Save milestones error:", err); }
  }

  async function unifyExcerpt(auditionId, excerptId, useExcerpt) {
    // Replace an excerpt's text in a given audition to match another excerpt's text
    var aud = data.auditions.find(function(a) { return a.id === auditionId; });
    if (!aud) return;
    var updatedExcerpts = aud.excerpts.map(function(e) {
      if (e.id !== excerptId) return e;
      if (useExcerpt.structured) {
        return {...e, structured: true, piece: useExcerpt.piece, movement: useExcerpt.movement || "", measures: e.measures || useExcerpt.measures || "", freeText: ""};
      } else {
        return {...e, structured: false, freeText: useExcerpt.freeText, piece: "", movement: "", measures: ""};
      }
    });
    var updatedAud = {...aud, excerpts: updatedExcerpts};
    await saveAudition(updatedAud, {quiet: true});
  }

  async function saveProfile(profile) {
    await updateSettings({profile: profile});
    // Sync to profiles table for friends feature
    var displayName = (profile.firstName || "") + (profile.lastName ? " " + profile.lastName : "");
    if (displayName.trim()) {
      updateMyProfile(userId, {
        display_name: displayName.trim(),
        avatar_id: profile.avatarId || "",
        instrument: profile.instrument || "",
      }).catch(function(e) { console.log("Profile sync note:", e.message); });
    }
  }

  async function handleSignOut() {
    await supabase.auth.signOut();
  }

  var settings = data.settings || DEFAULT_SETTINGS;

  var sorted = useMemo(function() {
    return [...data.auditions].sort(function(a,b) {
      return (a.date ? new Date(a.date) : new Date("2099-01-01")) - (b.date ? new Date(b.date) : new Date("2099-01-01"));
    });
  }, [data.auditions]);

  var hasActiveMilestones = useMemo(function() {
    return ((data.settings || {}).milestonesList || []).some(function(m) {
      return !m.completed && daysUntil(m.date) <= 7;
    });
  }, [data.settings]);

  var customLabels = useMemo(function() {
    var seen = {};
    data.auditions.forEach(function(a) { if (getType(a).id === "other" && a.customLabel) seen[a.customLabel.trim()] = true; });
    return Object.keys(seen);
  }, [data.auditions]);

  var [remindersDismissed, setRemindersDismissed] = useState(false);

  var urgentMilestones = useMemo(function() {
    if (loading) return [];
    var mList = (data.settings || {}).milestonesList || [];
    var urgent = [];
    mList.forEach(function(m) {
      if (m.completed) return;
      var d = daysUntil(m.date);
      if (d >= -1 && d <= 3) {
        var tagNames = (m.auditionIds || []).map(function(aid) {
          var a = data.auditions.find(function(x){return x.id === aid});
          return a ? getShortName(a) : "";
        }).filter(Boolean).join(", ");
        urgent.push({label: m.label, orchestra: tagNames, daysLeft: d});
      }
    });
    urgent.sort(function(a, b) { return a.daysLeft - b.daysLeft; });
    return urgent;
  }, [data.auditions, data.settings, loading]);

  if (loading) {
    return (<div className="max-w-4xl mx-auto p-4 text-center py-20"><p className="font-serif italic text-gray-400">Tuning up…</p></div>);
  }

  return (
    <div className="max-w-4xl mx-auto px-4 pt-5 pb-16 space-y-5 font-sans">
      <div className="flex items-center justify-between">
        <ProvaWordmark size={28} />
        <div className="flex items-center gap-1">
          <span className="text-xs text-gray-400 hidden sm:inline mr-2">{session.user.email}</span>
          <Btn variant="ghost" onClick={function(){exportCSV(data)}} className="text-xs !px-3 !py-1.5">Export CSV</Btn>
          <Btn variant="ghost" onClick={handleSignOut} className="text-xs !px-3 !py-1.5">Sign Out</Btn>
        </div>
      </div>
      <div className="pt-2">
        <h1 className="text-2xl sm:text-3xl font-semibold text-gray-900 flex items-center gap-3">
          {(function() {
            var avatarId = settings.profile && settings.profile.avatarId;
            var comp = avatarId && COMPOSER_AVATARS.find(function(c) { return c.id === avatarId; });
            if (comp) return <ComposerAvatarSVG composer={comp} size={40} />;
            return <ConductorAvatar mood="happy" size={40} />;
          })()}
          <span>{(function() {
            var profile = settings.profile;
            var name = profile && profile.firstName;
            var isBirthday = false;
            if (profile && profile.birthday) {
              var today = new Date();
              var bday = new Date(profile.birthday + "T12:00:00");
              isBirthday = today.getMonth() === bday.getMonth() && today.getDate() === bday.getDate();
            }
            if (name && isBirthday) return "Happy Birthday, " + name + "! 🎂";
            if (name) return "Hi, " + name + "!";
            return "Welcome back";
          })()}</span>
        </h1>
        <p className="font-serif text-sm text-gray-500 italic mt-2 pl-[52px] max-w-xl">{dailyQuote}</p>
      </div>

      {urgentMilestones.length > 0 && !remindersDismissed && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ConductorAvatar mood="happy" size={24} />
              <span className="text-sm font-semibold text-amber-800">Milestone Reminder!</span>
            </div>
            <button onClick={function(){setRemindersDismissed(true)}} className="text-amber-400 hover:text-amber-600 text-sm">✕</button>
          </div>
          {urgentMilestones.map(function(m, i) {
            return (
              <div key={i} className="flex items-center gap-2 text-sm text-amber-800">
                <span className={"font-bold " + (m.daysLeft <= 0 ? "text-red-600" : m.daysLeft === 1 ? "text-red-500" : "text-amber-600")}>
                  {m.daysLeft < 0 ? "Overdue!" : m.daysLeft === 0 ? "Today!" : m.daysLeft === 1 ? "Tomorrow!" : m.daysLeft + " days left"}
                </span>
                <span>—</span>
                <span>{m.label}</span>
                {m.orchestra && <span className="text-amber-500">({m.orchestra})</span>}
              </div>
            );
          })}
          <button onClick={function(){setTab("milestones"); setRemindersDismissed(true)}} className="text-xs text-amber-700 hover:text-amber-900 font-medium">Go to Milestones →</button>
        </div>
      )}

      <nav className="sticky top-0 z-20 -mx-4 px-4 py-2 bg-gray-50/85 backdrop-blur supports-[backdrop-filter]:bg-gray-50/70"><div className="flex gap-1 p-1 bg-gray-100 rounded-full overflow-x-auto no-scrollbar ring-1 ring-gray-200/70">
        {[["performances","Performances"],["planner","Prep Planner"],["practice","Practice"],["milestones","Milestones"],["reflections","Reflections"],["friends","Friends"],["profile","Profile"],["settings","Settings"]].map(function(item) {
          return (
            <TabBtn key={item[0]} label={item[1]} active={tab === item[0]} onClick={function(){setTab(item[0])}} alert={(item[0] === "planner" || item[0] === "milestones") && hasActiveMilestones} />
          );
        })}
      </div></nav>

      {tab === "performances" && (
        <div className="space-y-4">
          {editing ? (
            <PerformanceForm
              key={editing}
              initial={editing === "new" ? null : data.auditions.find(function(a){return a.id === editing})}
              defaultType={perfFilter !== "all" ? perfFilter : "orchestral"}
              onSave={saveAudition}
              onCancel={function(){setEditing(null)}}
              allAuditions={data.auditions}
              customLabels={customLabels}
              settings={settings}
            />
          ) : (
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <Btn onClick={function(){setEditing("new")}}>+ New performance</Btn>
              <p className="text-xs text-gray-400">Auditions, juries, competitions, recitals, or anything you name yourself.</p>
            </div>
          )}
          {(function() {
            var present = TYPE_ORDER.filter(function(id) { return data.auditions.some(function(a) { return getType(a).id === id; }); });
            var filter = present.indexOf(perfFilter) >= 0 ? perfFilter : "all";
            var shown = filter === "all" ? sorted : sorted.filter(function(a) { return getType(a).id === filter; });
            var activeSorted = shown.filter(isActive);
            var pastSorted = shown.filter(function(a) { return !isActive(a); });

            function renderCard(a) {
              var d = daysUntil(a.date);
              var t = getType(a);
              var list = a.checklist || [];
              var doneCount = list.filter(function(c){return c.done}).length;
              var deadlines = detailDeadlines(a).filter(function(x){return daysUntil(x.date) >= 0});
              var textDetails = t.details.filter(function(f) { return f.type !== "date" && (a.details || {})[f.key]; });
              return (
                <div key={a.id} className="bg-white border border-gray-200/70 rounded-2xl shadow-sm p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <TypeChip perf={a} />
                      <h3 className="font-serif text-lg font-semibold text-gray-900 mt-1.5 leading-snug">{a.orchestra} {getShortName(a) && getShortName(a) !== a.orchestra && <span className="font-sans text-sm font-normal text-gray-400">({getShortName(a)})</span>}</h3>
                      <p className="text-sm text-gray-500">{[a.date ? fmtDate(a.date) : "No date yet", a.location, a.round].filter(Boolean).join(" · ")}</p>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <Badge perf={a} />
                      {isActive(a) && a.date && d >= 0 && d < 999 && (<span className={"text-xs " + (d <= 7 ? "text-red-600 font-bold" : "text-gray-400")}>{d === 0 ? "today" : d + "d"}</span>)}
                    </div>
                  </div>
                  {(deadlines.length > 0 || textDetails.length > 0) && (
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-500">
                      {deadlines.map(function(x) { return (<span key={x.key}><span className="text-gray-400">{x.label}:</span> <span className={daysUntil(x.date) <= 7 ? "text-red-600 font-medium" : "text-gray-700"}>{fmtDate(x.date)}</span></span>); })}
                      {textDetails.map(function(f) { return (<span key={f.key}><span className="text-gray-400">{f.label}:</span> <span className="text-gray-700">{a.details[f.key]}</span></span>); })}
                    </div>
                  )}
                  {(a.excerpts || []).length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {a.excerpts.map(function(e) { return (<span key={e.id} className="text-xs bg-gray-50 text-gray-700 ring-1 ring-inset ring-gray-200 px-2 py-0.5 rounded-full">{excLabel(e)}</span>); })}
                    </div>
                  )}
                  {list.length > 0 && isActive(a) && (
                    <div className="flex items-center gap-2">
                      <div className="flex-1 bg-gray-100 rounded-full h-1.5"><div className="bg-brass-500 h-1.5 rounded-full transition-all" style={{width: Math.round(doneCount / list.length * 100) + "%"}} /></div>
                      <span className="text-xs text-gray-400 shrink-0">Prep checklist {doneCount} of {list.length}</span>
                    </div>
                  )}
                  {a.notes && (<p className="text-sm text-gray-500 italic">{a.notes}</p>)}
                  <div className="flex gap-2 pt-1 -ml-3">
                    <Btn variant="ghost" className="text-xs" onClick={function(){setEditing(a.id); window.scrollTo({top:0,behavior:"smooth"})}}>Edit</Btn>
                    {isActive(a) && <Btn variant="ghost" className="text-xs" onClick={function(){setTab("planner")}}>Plan prep</Btn>}
                    {!isActive(a) && <Btn variant="ghost" className="text-xs" onClick={function(){setTab("reflections")}}>Reflect</Btn>}
                    <Btn variant="danger" className="text-xs" onClick={function(){deleteAudition(a.id)}}>Delete</Btn>
                  </div>
                </div>
              );
            }

            if (data.auditions.length === 0 && !editing) {
              return (
                <div className="bg-white border border-gray-200/70 rounded-2xl shadow-sm p-6 text-center space-y-4">
                  <div>
                    <h3 className="font-serif text-xl font-semibold text-gray-900">What's your next performance?</h3>
                    <p className="text-sm text-gray-500 mt-1">Pick one and Prova sets up the prep that fits it.</p>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-w-xl mx-auto">
                    {TYPE_ORDER.map(function(id) {
                      var t = PERFORMANCE_TYPES[id];
                      return (<button key={id} type="button" onClick={function(){setPerfFilter(id); setEditing("new")}} className="flex items-center gap-2 text-left px-3 py-2.5 rounded-xl text-sm bg-gray-50 text-gray-700 ring-1 ring-inset ring-gray-200 hover:bg-white hover:ring-indigo-300 transition-colors"><span aria-hidden="true" className="text-base">{t.icon}</span><span className="leading-tight">{id === "other" ? "Something else" : t.label}</span></button>);
                    })}
                  </div>
                </div>
              );
            }

            return (
              <>
                {present.length > 1 && (
                  <div className="flex flex-wrap gap-1.5">
                    <button type="button" onClick={function(){setPerfFilter("all")}} className={"text-xs px-2.5 py-1 rounded-full transition-colors " + (filter === "all" ? "bg-gray-800 text-white" : "bg-white text-gray-500 ring-1 ring-inset ring-gray-200 hover:bg-gray-100")}>All ({sorted.length})</button>
                    {present.map(function(id) {
                      var t = PERFORMANCE_TYPES[id];
                      var n = sorted.filter(function(a){return getType(a).id === id}).length;
                      return (<button key={id} type="button" onClick={function(){setPerfFilter(id)}} className={"text-xs px-2.5 py-1 rounded-full transition-colors " + (filter === id ? t.chipOn : "bg-white text-gray-500 ring-1 ring-inset ring-gray-200 hover:bg-gray-100")}><span aria-hidden="true">{t.icon}</span> {t.short} ({n})</button>);
                    })}
                  </div>
                )}
                <OverlapMap auditions={shown} />
                {activeSorted.map(renderCard)}
                {activeSorted.length === 0 && pastSorted.length > 0 && (<p className="text-sm text-gray-400 text-center py-4">Nothing upcoming here right now.</p>)}
                {pastSorted.length > 0 && (
                  <div className="pt-2">
                    <button onClick={function(){setShowPast(!showPast)}} className="flex items-center gap-2 text-sm text-gray-400 hover:text-gray-600 transition-colors w-full">
                      <div className="flex-1 border-t border-gray-200" />
                      <span className="shrink-0">{showPast ? "Hide" : "Show"} past performances ({pastSorted.length})</span>
                      <span className={"transition-transform " + (showPast ? "rotate-180" : "")}>▼</span>
                      <div className="flex-1 border-t border-gray-200" />
                    </button>
                    {showPast && (
                      <div className="space-y-4 mt-4 opacity-75">
                        {pastSorted.map(renderCard)}
                      </div>
                    )}
                  </div>
                )}
              </>
            );
          })()}
        </div>
      )}

      {tab === "planner" && (
        <PrepPlanner auditions={data.auditions} readiness={data.readiness || {}} onSetReadiness={setReadinessLevel} practiceLog={data.practiceLog} settings={settings} milestones={(data.settings || {}).milestonesList || []} onSwitchTab={setTab} onUnifyExcerpt={unifyExcerpt} onSavePerformance={saveAudition} />
      )}

      {tab === "milestones" && (
        <MilestonesTab auditions={data.auditions} milestones={(data.settings || {}).milestonesList || []} onSaveMilestones={saveMilestonesList} settings={settings} />
      )}

      {tab === "practice" && (
        <PracticeTab auditions={data.auditions} practiceLog={data.practiceLog} onAdd={addPractice} onDelete={deletePractice} onUpdate={updatePractice} settings={settings} />
      )}

      {tab === "reflections" && (
        <ReflectionsTab auditions={data.auditions} reflections={(data.settings || {}).reflections || {}} onSave={saveReflection} />
      )}

      {tab === "friends" && (
        <FriendsTab userId={userId} userEmail={session.user.email} userSettings={data.settings || {}} />
      )}

      {tab === "profile" && (
        <ProfileTab profile={(data.settings || {}).profile || {}} onSave={saveProfile} />
      )}

      {tab === "settings" && (
        <SettingsPanel settings={settings} onUpdate={updateSettings} userId={userId} />
      )}

      {(tab === "practice" || tab === "planner" || tab === "milestones") && (
        <ConductorChat auditions={data.auditions} practiceLog={data.practiceLog} readiness={data.readiness || {}} messages={conductorMessages} onSetMessages={setConductorMessages} />
      )}
    </div>
  );
}
