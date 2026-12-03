import { useState, useEffect, useMemo, useRef } from "react";
import {
  savePushSubscription, removePushSubscription,
  fetchMyProfile,
  searchUserByEmail, searchUserByInviteCode,
  fetchFriendships, sendFriendRequest, respondToFriendRequest, removeFriendship, fetchFriendProfiles,
  fetchActivityFeed,
  sendEncouragement, fetchMyEncouragements, markEncouragementRead, markAllEncouragmentsRead,
  callApi,
} from "./core/store";
import {
  getKind, kindLabel, kindsForTemplate, shippedKind,
  statusOptions, isActive, starterChecklist, starterItems,
  milestoneTemplate, detailDeadlines, reflectionFields, readinessWord,
} from "./core/templates";
import {
  READINESS, RVAL, gid, daysUntil, fmtDate, localDateStr, minsToHM, itemLabel, normItem, itemCore, wordOverlap,
  findFuzzyMatches, autoAbbrev, getShortName, timeAgo, newEvent, milestonesFromTemplate,
} from "./core/model";
import {
  Btn, Inp, Sel, Tag, Badge, KindChip, EventTag, RBadge, Dynamic, DYNAMICS, Glyph, Avatar,
  INSTRUMENTS, COMPOSER_AVATARS, ComposerAvatarSVG,
} from "./ui";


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


var API_KEY = import.meta.env.VITE_ANTHROPIC_API_KEY || "";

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
        {type: "text", text: 'Extract all repertoire (pieces, movements and items) from this event, jury, competition or recital list. Return ONLY a JSON array, no markdown, no backticks. Each object: "piece" (composer and work), "movement" (or ""), "measures" (or "").'}
      ]}]
    })
  });
  var data = await resp.json();
  var text = (data.content || []).map(function(b){return b.text || ""}).join("");
  return JSON.parse(text.replace(/```json|```/g, "").trim());
}

function BirdPopup(props) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-30" onClick={props.onClose}>
      <div className="bg-white rounded-2xl p-6 shadow-2xl max-w-xs text-center relative" onClick={function(e){e.stopPropagation()}}>
        <div className="text-6xl mb-2"></div>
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
    <div className="sheet p-4 space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium text-gray-700">
          {mode === "item" ? "Piece Timer" : "Session Timer"}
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

function ItemChip(props) {
  var e = props.item;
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
    : itemLabel(e));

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

function ItemInput(props) {
  var items = props.items;
  var onChange = props.onChange;
  var allEvents = props.allEvents || [];
  var currentEventId = props.currentEventId || "";
  var ptype = props.kind;
  var [mode, setMode] = useState(props.kind && props.kind.preferFreeText ? "free" : "structured");
  var [draft, setDraft] = useState({freeText:"", piece:"", movement:"", measures:""});
  var [uploading, setUploading] = useState(false);
  var [err, setErr] = useState("");
  var [matchSuggestions, setMatchSuggestions] = useState([]);
  var [addingPassageTo, setAddingPassageTo] = useState(null);
  var [passageDraft, setPassageDraft] = useState({movement:"", measures:""});

  // Group items by piece for display
  var grouped = useMemo(function() {
    var map = {};
    var order = [];
    items.forEach(function(e) {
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
  }, [items]);

  // Build all existing items from other events
  var otherItems = useMemo(function() {
    var results = [];
    allEvents.forEach(function(a) {
      if (a.id === currentEventId) return;
      (a.items || []).forEach(function(e) {
        results.push({...e, _title: a.title, _shortName: getShortName(a), _eventId: a.id});
      });
    });
    return results;
  }, [allEvents, currentEventId]);

  function checkForMatches(newItems) {
    if (otherItems.length === 0) return;
    var suggestions = [];
    newItems.forEach(function(newEx) {
      var matches = findFuzzyMatches(newEx, otherItems);
      if (matches.length > 0) {
        suggestions.push({newItem: newEx, match: matches[0].item, score: matches[0].score});
      }
    });
    if (suggestions.length > 0) setMatchSuggestions(suggestions);
  }

  function acceptMatch(suggestion) {
    // Replace the new item's text with the existing one's text so they normalize the same
    var updated = items.map(function(e) {
      if (e.id !== suggestion.newItem.id) return e;
      if (suggestion.match.structured) {
        return {...e, structured: true, piece: suggestion.match.piece, movement: suggestion.match.movement || "", measures: e.measures || suggestion.match.measures || "", freeText: ""};
      } else {
        return {...e, structured: false, freeText: suggestion.match.freeText, piece: "", movement: "", measures: ""};
      }
    });
    onChange(updated);
    setMatchSuggestions(matchSuggestions.filter(function(s) { return s.newItem.id !== suggestion.newItem.id; }));
  }

  function dismissMatch(suggestionId) {
    setMatchSuggestions(matchSuggestions.filter(function(s) { return s.newItem.id !== suggestionId; }));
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
    var newList = [...items, entry];
    onChange(newList);
    checkForMatches([entry]);
    // Keep piece and movement for quick adding of another passage from same piece
    setDraft({freeText:"", piece: draft.piece, movement: draft.movement, measures:""});
  }

  function addPassage(group) {
    if (!passageDraft.movement.trim() && !passageDraft.measures.trim()) return;
    var entry = {structured: true, piece: group.piece, movement: passageDraft.movement.trim(), measures: passageDraft.measures.trim(), id: gid()};
    onChange([...items, entry]);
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
      var extracted = await extractPDF(file);
      var newItems = extracted.map(function(it) {
        return {id: gid(), structured: true, piece: it.piece || "", movement: it.movement || "", measures: it.measures || ""};
      });
      var newList = [...items, ...newItems];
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
            <span className="text-sm"></span>
            <span className="text-sm font-semibold text-emerald-800">Similar repertoire found on your other performances</span>
          </div>
          <p className="text-xs text-emerald-600">Use the same name so practice time counts for both.</p>
          {matchSuggestions.map(function(sug) {
            return (
              <div key={sug.newItem.id} className="bg-white border border-emerald-200 rounded-lg p-3 space-y-2">
                <div className="flex items-start gap-2">
                  <div className="flex-1 min-w-0">
                    <div className="text-xs text-gray-500">This one:</div>
                    <div className="text-sm font-medium text-gray-800">{itemLabel(sug.newItem)}</div>
                  </div>
                  <div className="text-gray-300 self-center">→</div>
                  <div className="flex-1 min-w-0">
                    <div className="text-xs text-gray-500">On {sug.match._shortName || sug.match._title}:</div>
                    <div className="text-sm font-medium text-emerald-700">{itemLabel(sug.match)}</div>
                  </div>
                </div>
                <div className="flex gap-2 justify-end">
                  <button onClick={function(){dismissMatch(sug.newItem.id)}} className="text-xs text-gray-400 hover:text-gray-600 px-2 py-1">Keep mine</button>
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
      {items.length > 0 && (
        <div>
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-gray-500">{items.length} {ptype.repNoun}{items.length !== 1 ? "s" : ""}</span>
            {items.length > 3 && <button onClick={function(){onChange([])}} className="text-xs text-red-400 hover:text-red-600">Clear all</button>}
          </div>
          <div className="space-y-2">
            {grouped.map(function(g) {
              if (g.isFree) {
                var e = g.entries[0];
                return (
                  <ItemChip key={e.id} item={e} onDelete={function(){onChange(items.filter(function(x){return x.id !== e.id}))}} onUpdate={function(updated){onChange(items.map(function(x){return x.id === e.id ? updated : x}))}} />
                );
              }
              return (
                <div key={g.key} className="bg-gray-50 rounded-lg px-3 py-2 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-gray-800">{g.piece}</span>
                    <button onClick={function(){setAddingPassageTo(addingPassageTo === g.key ? null : g.key); setPassageDraft({movement:"", measures:""})}} className="text-xs text-indigo-500 hover:text-indigo-700">+ {ptype.showMeasures ? "item" : "movement"}</button>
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
                          <ItemChip item={e} onDelete={function(){onChange(items.filter(function(x){return x.id !== e.id}))}} onUpdate={function(updated){onChange(items.map(function(x){return x.id === e.id ? updated : x}))}} showMeasuresOnly={true} displayLabel={detail} />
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

export function OverlapMap(props) {
  var events = props.events;

  var active = events.filter(isActive);
  if (active.length < 2) return null;

  // Assign stable colors to events
  var colorMap = {};
  active.forEach(function(a, i) { colorMap[a.id] = OVERLAP_COLORS[i % OVERLAP_COLORS.length]; });

  // Build a map of normKey → [{event, item}]
  var repMap = {};
  active.forEach(function(a) {
    (a.items || []).forEach(function(e) {
      var key = normItem(e);
      if (!repMap[key]) repMap[key] = {label: itemLabel(e), events: []};
      var short = getShortName(a);
      if (!repMap[key].events.find(function(x){return x.id === a.id})) {
        repMap[key].events.push({id: a.id, short: short, color: colorMap[a.id]});
      }
    });
  });

  // Filter to only overlapping pieces (2+ events)
  var overlaps = Object.values(repMap).filter(function(r) { return r.events.length >= 2; });
  overlaps.sort(function(a, b) { return b.events.length - a.events.length; });

  // Also find unique pieces per event
  var uniques = {};
  active.forEach(function(a) {
    uniques[a.id] = [];
    (a.items || []).forEach(function(e) {
      var key = normItem(e);
      if (repMap[key] && repMap[key].events.length === 1) {
        uniques[a.id].push(itemLabel(e));
      }
    });
  });

  if (overlaps.length === 0) return null;

  return (
    <div className="sheet p-4 space-y-3 shadow-sm">
      <div className="flex items-center gap-2">
        <span className="text-base"></span>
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
          var intensity = r.events.length >= 3 ? "border-l-4 border-l-amber-400 bg-amber-50" : "border-l-4 border-l-indigo-300 bg-gray-50";
          return (
            <div key={i} className={"rounded-lg px-3 py-2 " + intensity}>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-sm font-medium text-gray-800">{r.label}</span>
                <div className="flex gap-1">
                  {r.events.map(function(a) {
                    return (
                      <span key={a.id} className={"text-xs px-2 py-0.5 rounded-full border font-medium " + a.color}>
                        {a.short}
                      </span>
                    );
                  })}
                </div>
              </div>
              {r.events.length >= 3 && (
                <p className="text-xs text-amber-600 mt-1 font-medium">High priority: on {r.events.length} programs</p>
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

function KindPicker(props) {
  var kinds = props.kinds;
  if (kinds.length < 2) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {kinds.map(function(k) {
        var on = props.value === k.id;
        return (
          <button key={k.id} type="button" onClick={function(){props.onChange(k.id)}} aria-pressed={on}
            className={"text-left px-3 py-2 text-sm border transition-colors " + (on ? "bg-indigo-600 text-white border-gray-900 font-bold" : "bg-white text-gray-700 border-gray-300 hover:border-gray-900")}>
            {k.label}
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
    <div className="space-y-1">
      {items.map(function(c) {
        return (
          <div key={c.id} className="flex items-center gap-2 border-b border-gray-200 px-1 py-1.5 group">
            <input type="checkbox" checked={!!c.done} onChange={function(){onChange(items.map(function(x){return x.id === c.id ? {...x, done: !x.done} : x}))}} />
            <span className={"flex-1 text-sm " + (c.done ? "line-through text-gray-400" : "text-gray-800")}>{c.label}</span>
            <button type="button" onClick={function(){onChange(items.filter(function(x){return x.id !== c.id}))}} className="text-gray-400 hover:text-red-600 text-sm" aria-label={"Remove " + c.label}>&times;</button>
          </div>
        );
      })}
      <div className="flex gap-2 pt-1">
        <input className="field flex-1" value={draft} onChange={function(e){setDraft(e.target.value)}} onKeyDown={function(e){if(e.key === "Enter"){e.preventDefault(); add();}}} placeholder={props.placeholder || "Add a task..."} />
        <Btn variant="secondary" type="button" onClick={add} disabled={!draft.trim()}>Add</Btn>
      </div>
    </div>
  );
}

// The form for any event. Which fields it shows, and what they are called,
// comes from the prep's template and the kind of event chosen.
export function EventForm(props) {
  var initial = props.initial;
  var onSave = props.onSave;
  var onCancel = props.onCancel;
  var allEvents = props.allEvents || [];
  var customLabels = props.customLabels || [];
  var tpl = props.template;
  var kinds = kindsForTemplate(tpl.id);
  var [f, setF] = useState(initial ? {...initial, details: {...(initial.details || {})}, checklist: initial.checklist || []} : newEvent(props.defaultKind, tpl.id, props.prepId));
  var [autoShort, setAutoShort] = useState(!initial || !initial.shortName);
  var [touched, setTouched] = useState({checklist: !!initial, items: !!initial});
  var [seedMilestones, setSeedMilestones] = useState(!initial);
  var [more, setMore] = useState(!tpl.simple);

  var k = getKind(f);

  function s(key, v) {
    setF(function(prev) {
      var next = {...prev, [key]: v};
      if (key === "title" && autoShort) next.shortName = autoAbbrev(v);
      return next;
    });
  }

  function setKind(id) {
    setF(function(prev) {
      var next = {...prev, kind: id};
      if (!touched.checklist) next.checklist = starterChecklist(id, tpl.id);
      if (!touched.items) next.items = starterItems(id, tpl.id);
      if (statusOptions(next).indexOf(next.status) < 0 || !initial) next.status = getKind(next).statuses[0].value;
      return next;
    });
  }

  function setDetail(key, v) {
    setF(function(prev) { return {...prev, details: {...(prev.details || {}), [key]: v}}; });
  }

  function setShort(v) {
    setAutoShort(false);
    setF(function(prev) { return {...prev, shortName: v}; });
  }

  var template = milestoneTemplate(f.kind, tpl.id);
  var seedable = template.filter(function(m) { return f.date && daysUntil(f.date) - m.daysOut >= 0; });
  var canSave = f.title.trim() && (!k.selfLabelled || (f.customLabel || "").trim());
  var word = tpl.words.event;

  return (
    <div className="sheet p-5 sm:p-6 space-y-6">
      <div>
        <div className="caps text-indigo-600">{initial ? "Edit" : "New"}</div>
        <h3 className="text-2xl font-bold text-gray-900 leading-tight">{initial ? (f.title || kindLabel(f)) : (tpl.simple ? "What are you getting ready for?" : "Add " + (/^[aeiou]/i.test(word) ? "an " : "a ") + word)}</h3>
      </div>
      {(kinds.length > 1 || k.selfLabelled) && (
        <div className="space-y-2">
          {kinds.length > 1 && <label className="caps text-gray-600 block">Kind</label>}
          <KindPicker kinds={kinds} value={k.id} onChange={setKind} />
          {k.selfLabelled && (
            <div className="pt-1">
              <Inp label="What kind of event is it?" list="prova-custom-kinds" value={f.customLabel || ""} onChange={function(e){s("customLabel", e.target.value)}} placeholder="Chamber festival, church service, masterclass..." />
              <datalist id="prova-custom-kinds">
                {customLabels.map(function(l) { return <option key={l} value={l} />; })}
              </datalist>
            </div>
          )}
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Inp label={k.hostLabel} value={f.title} onChange={function(e){s("title",e.target.value)}} placeholder={k.hostPlaceholder} />
        <Inp label="Date" type="date" value={f.date} onChange={function(e){s("date",e.target.value)}} />
        {more && <Inp label="Short name" value={f.shortName} onChange={function(e){setShort(e.target.value)}} placeholder={k.shortPlaceholder} />}
        <Inp label={tpl.simple ? "Where" : "Location"} value={f.location} onChange={function(e){s("location",e.target.value)}} placeholder={k.locationPlaceholder} />
        {more && (
          <div>
            <Inp label={k.roundLabel} list={"prova-stages-" + k.id} value={f.stage} onChange={function(e){s("stage",e.target.value)}} placeholder={k.rounds.length ? k.rounds.slice(0, 3).join(" / ") : "Optional"} />
            <datalist id={"prova-stages-" + k.id}>
              {k.rounds.map(function(r) { return <option key={r} value={r} />; })}
            </datalist>
          </div>
        )}
        {(more || initial) && <Sel label={tpl.simple ? "How is it going?" : "Status"} value={f.status} onChange={function(e){s("status",e.target.value)}} options={statusOptions(f)} />}
      </div>
      <div>
        <label className="caps text-gray-600 block mb-2">{k.repLabel}</label>
        {!initial && !touched.items && f.items.length > 0 && (
          <p className="text-sm text-gray-600 mb-2 tempo">A usual starting list for this. Change it to match this year's requirements.</p>
        )}
        <ItemInput items={f.items} onChange={function(list){setTouched(function(t){return {...t, items: true}}); s("items", list)}} allEvents={allEvents} currentEventId={f.id} kind={k} />
      </div>
      <div className="space-y-2">
        <h4 className="caps text-gray-600">{tpl.simple ? "To-do list" : "Prep checklist"}</h4>
        <ChecklistEditor items={f.checklist} onChange={function(items){setTouched(function(t){return {...t, checklist: true}}); s("checklist", items);}} />
        {f.checklist.length === 0 && (
          <button type="button" onClick={function(){s("checklist", starterChecklist(k.id, tpl.id))}} className="text-sm text-indigo-600 underline underline-offset-2">Start from the suggested list</button>
        )}
      </div>
      {tpl.simple && !more && (
        <button type="button" onClick={function(){setMore(true)}} className="text-sm text-indigo-600 underline underline-offset-2">More details (deadlines, round, notes)</button>
      )}
      {more && k.details.length > 0 && (
        <div className="space-y-2">
          <h4 className="caps text-gray-600">{tpl.simple ? "Deadlines and details" : k.short + " details"}</h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {k.details.map(function(d) {
              return (<Inp key={d.key} label={d.label} type={d.type === "date" ? "date" : "text"} value={(f.details || {})[d.key] || ""} onChange={function(e){setDetail(d.key, e.target.value)}} placeholder={d.placeholder || ""} />);
            })}
          </div>
        </div>
      )}
      {more && (
        <div>
          <label className="caps text-gray-600 block mb-1">Notes</label>
          <textarea className="field" rows={2} value={f.notes} onChange={function(e){s("notes",e.target.value)}} placeholder="Feedback, thoughts..." />
        </div>
      )}
      {!initial && (
        <label className={"flex items-start gap-2 text-sm px-3 py-2 border " + (seedable.length ? "border-gray-900 text-gray-800" : "border-dashed border-gray-300 text-gray-500")}>
          <input type="checkbox" className="mt-1" checked={seedMilestones && seedable.length > 0} disabled={!seedable.length} onChange={function(e){setSeedMilestones(e.target.checked)}} />
          <span>
            {seedable.length
              ? "Add " + seedable.length + " suggested " + (tpl.simple ? "step" : "milestone") + (seedable.length !== 1 ? "s" : "") + " leading up to it (" + seedable.map(function(m){return m.label}).slice(0, 2).join("; ") + (seedable.length > 2 ? "…" : "") + ")"
              : "Set a date to get suggested " + (tpl.simple ? "steps" : "milestones") + " leading up to it."}
          </span>
        </label>
      )}
      <div className="flex gap-3 justify-end">
        <Btn variant="secondary" onClick={onCancel}>Cancel</Btn>
        <Btn onClick={function(){onSave(f, {seedMilestones: !initial && seedMilestones && seedable.length > 0})}} disabled={!canSave}>Save</Btn>
      </div>
    </div>
  );
}

function RunThroughPanel(props) {
  var events = props.events;
  var milestones = props.milestones || [];
  var onSwitchTab = props.onSwitchTab;
  var upcoming = milestones.filter(function(m) {
    if (m.completed) return false;
    var d = daysUntil(m.date);
    return d <= 7;
  }).sort(function(a, b) { return a.date < b.date ? -1 : 1; });
  if (!upcoming.length) return null;

  return (
    <div className="sheet p-4 space-y-2">
      <div className="flex items-center justify-between">
        <h4 className="text-sm font-semibold text-gray-800">Milestones this week</h4>
        {onSwitchTab && (
          <button onClick={function(){onSwitchTab("milestones")}} className="text-xs text-indigo-500 hover:text-indigo-700 font-medium">View all →</button>
        )}
      </div>
      <div className="space-y-1">
        {upcoming.slice(0, 5).map(function(m) {
          var d = daysUntil(m.date);
          var tagged = (m.eventIds || []).map(function(id){return events.find(function(a){return a.id === id})}).filter(Boolean);
          return (
            <div key={m.id} className="flex items-center gap-2 text-sm flex-wrap">
              <span className={"text-xs font-semibold w-16 shrink-0 " + (d < 0 ? "text-red-600" : d <= 1 ? "text-amber-600" : "text-gray-500")}>{d < 0 ? "Overdue" : d === 0 ? "Today" : d === 1 ? "Tomorrow" : "In " + d + "d"}</span>
              <span className="text-gray-800">{m.label}</span>
              {tagged.map(function(a){return <EventTag key={a.id} event={a} />;})}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function MilestonesTab(props) {
  var events = props.events;
  var milestones = props.milestones || [];
  var onSaveMilestones = props.onSaveMilestones;
  var [showCompleted, setShowCompleted] = useState(false);
  var [adding, setAdding] = useState(false);
  var [draft, setDraft] = useState({label:"", date:"", eventIds:[], note:""});
  var [editingId, setEditingId] = useState(null);

  var activeEvents = events.filter(isActive);
  var settings = props.settings || {};

  // Performances with a date whose suggested milestones haven't been added yet
  var suggestions = activeEvents.map(function(a) {
    var existing = milestones.filter(function(m) { return (m.eventIds || []).indexOf(a.id) >= 0; }).map(function(m) { return m.label; });
    var items = milestonesFromTemplate(a).filter(function(m) { return existing.indexOf(m.label) < 0; });
    return {perf: a, items: items};
  }).filter(function(x) { return x.items.length > 0; });

  function addSuggested(sug) {
    onSaveMilestones(milestones.concat(sug.items));
  }

  function addMilestone() {
    if (!draft.label.trim() || !draft.date) return;
    var newM = {id: gid(), label: draft.label.trim(), date: draft.date, eventIds: draft.eventIds, completed: false, note: draft.note || ""};
    onSaveMilestones([...milestones, newM]);
    setDraft({label:"", date:"", eventIds:[], note:""});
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

  function toggleEventTag(audId) {
    var current = draft.eventIds;
    if (current.indexOf(audId) >= 0) {
      setDraft({...draft, eventIds: current.filter(function(x){return x !== audId})});
    } else {
      setDraft({...draft, eventIds: [...current, audId]});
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
    var [eDraft, setEDraft] = useState({label: m.label, date: m.date, eventIds: m.eventIds || []});

    function saveEdits() {
      saveEdit(m.id, {label: eDraft.label.trim(), date: eDraft.date, eventIds: eDraft.eventIds});
      setEditMode(false);
    }

    function toggleEditAud(audId) {
      var c = eDraft.eventIds;
      if (c.indexOf(audId) >= 0) {
        setEDraft({...eDraft, eventIds: c.filter(function(x){return x !== audId})});
      } else {
        setEDraft({...eDraft, eventIds: [...c, audId]});
      }
    }

    var d = daysUntil(m.date);
    var urgency = m.completed ? "border-l-gray-300" : d < 0 ? "border-l-red-500" : d <= 3 ? "border-l-amber-400" : d <= 7 ? "border-l-yellow-400" : "border-l-indigo-400";

    var taggedAuds = (m.eventIds || []).map(function(aid) {
      return events.find(function(a) { return a.id === aid; });
    }).filter(Boolean);

    if (editMode) {
      return (
        <div className="bg-white border border-indigo-200 border-l-4 border-l-indigo-400 rounded-lg p-3 space-y-3">
          <Inp label="Description" value={eDraft.label} onChange={function(e){setEDraft({...eDraft, label: e.target.value})}} />
          <Inp label="Date" type="date" value={eDraft.date} onChange={function(e){setEDraft({...eDraft, date: e.target.value})}} />
          <div>
            <label className="text-xs font-medium text-gray-600 block mb-1">For which performances?</label>
            <div className="flex flex-wrap gap-1.5">
              {events.filter(isActive).map(function(a) {
                var selected = eDraft.eventIds.indexOf(a.id) >= 0;
                return (
                  <EventTag key={a.id} event={a} selected={selected} onClick={function(){toggleEditAud(a.id)}} />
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
                    <EventTag key={a.id} event={a} />
                  );
                })}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button onClick={function(){setEditMode(true); setEDraft({label: m.label, date: m.date, eventIds: m.eventIds || []})}} className="text-gray-300 hover:text-indigo-500 text-xs" title="Edit">✎</button>
            <button onClick={function(){setNoteOpen(!noteOpen)}} className={"text-xs " + (m.note ? "text-amber-500" : "text-gray-300 hover:text-gray-500")} title="Notes">{m.note ? "" : "＋"}</button>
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
        <p className="tempo text-gray-600">{props.template && props.template.simple ? "Small steps on the way to each event." : "The run-up to each date: play-throughs, mock rounds, deadlines."}</p>
        <Btn onClick={function(){setAdding(!adding)}}>{adding ? "Cancel" : (props.template && props.template.simple ? "Add a step" : "Add a milestone")}</Btn>
      </div>
      {adding && (
        <div className="sheet p-4 space-y-3 shadow-sm">
          <Inp label="What" value={draft.label} onChange={function(e){setDraft({...draft, label: e.target.value})}} placeholder="Mock jury for studio-mates" />
          <Inp label="Date" type="date" value={draft.date} onChange={function(e){setDraft({...draft, date: e.target.value})}} />
          <div>
            <label className="text-xs font-medium text-gray-600 block mb-1">For which performances? (optional)</label>
            <div className="flex flex-wrap gap-1.5">
              {activeEvents.map(function(a) {
                var selected = draft.eventIds.indexOf(a.id) >= 0;
                return (
                  <EventTag key={a.id} event={a} selected={selected} onClick={function(){toggleEventTag(a.id)}} />
                );
              })}
              {activeEvents.length === 0 && <span className="text-xs text-gray-400">Nothing upcoming to tag</span>}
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
                    <KindChip event={sug.perf} short />
                    <span className="text-sm font-medium text-gray-800">{sug.perf.title}</span>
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
      <Section title="Overdue" color="text-red-600" items={overdue} />
      <Section title="This Week" color="text-amber-600" items={thisWeek} />
      <Section title="Coming Up" color="text-gray-600" items={later} />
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

// A plain list of lines that can be added to and removed from.
function LineList(props) {
  var list = props.value || [];
  var [draft, setDraft] = useState("");
  function add() {
    if (!draft.trim()) return;
    props.onChange(list.concat([draft.trim()]));
    setDraft("");
  }
  return (
    <div className="space-y-1">
      {list.map(function(line, i) {
        return (
          <div key={i} className="flex items-center gap-2 border-b border-gray-200 px-1 py-1.5 text-sm">
            <input className="flex-1 bg-transparent focus:outline-none focus:bg-white" value={line} aria-label={props.label + " " + (i + 1)} onChange={function(e){props.onChange(list.map(function(x, j){return j === i ? e.target.value : x}))}} />
            <button type="button" onClick={function(){props.onChange(list.filter(function(_, j){return j !== i}))}} className="text-gray-400 hover:text-red-600" aria-label={"Remove " + line}>&times;</button>
          </div>
        );
      })}
      <div className="flex gap-2 pt-1">
        <input className="field flex-1" value={draft} onChange={function(e){setDraft(e.target.value)}} onKeyDown={function(e){if(e.key === "Enter"){e.preventDefault(); add();}}} placeholder={props.placeholder} />
        <Btn variant="secondary" type="button" onClick={add} disabled={!draft.trim()}>Add</Btn>
      </div>
    </div>
  );
}

// Edit what a new event of each kind starts with. Requirements differ by
// state, school and year, so nothing here is fixed.
export function TemplatesEditor(props) {
  var settings = props.settings;
  var tpl = props.template;
  var kinds = kindsForTemplate(tpl.id);
  var [kindId, setKindId] = useState(kinds[0].id);
  var k = kinds.find(function(x) { return x.id === kindId; }) || kinds[0];
  var [draft, setDraft] = useState(null);
  var [copyName, setCopyName] = useState("");
  var [saved, setSaved] = useState(false);
  var cur = draft || {starterItems: k.starterItems || [], checklist: k.checklist || [], milestones: k.milestones || []};
  var [newM, setNewM] = useState({daysOut: "", label: ""});

  function pick(id) { setKindId(id); setDraft(null); setSaved(false); }
  function edit(key, v) { setDraft({...cur, [key]: v}); setSaved(false); }

  function write(id, extra) {
    var next = {
      ...settings,
      kindOverrides: {...(settings.kindOverrides || {}), [id]: {starterItems: cur.starterItems.filter(Boolean), checklist: cur.checklist.filter(Boolean)}},
      milestoneTemplates: {...(settings.milestoneTemplates || {}), [id]: cur.milestones},
      ...(extra || {}),
    };
    props.onUpdate(next);
    setDraft(null);
    setSaved(true);
  }

  function saveCopy() {
    if (!copyName.trim()) return;
    var id = "ck" + gid();
    write(id, {customKinds: (settings.customKinds || []).concat([{id: id, templateId: tpl.id, basedOn: k.basedOn || k.id, label: copyName.trim()}])});
    setKindId(id);
    setCopyName("");
  }

  function reset() {
    var o = {...(settings.kindOverrides || {})}; delete o[k.id];
    var m = {...(settings.milestoneTemplates || {})}; delete m[k.id];
    props.onUpdate({...settings, kindOverrides: o, milestoneTemplates: m});
    setDraft(null);
  }

  function removeKind() {
    if (!window.confirm("Remove \"" + k.label + "\"? Events already made from it keep their lists.")) return;
    var o = {...(settings.kindOverrides || {})}; delete o[k.id];
    var m = {...(settings.milestoneTemplates || {})}; delete m[k.id];
    props.onUpdate({...settings, kindOverrides: o, milestoneTemplates: m, customKinds: (settings.customKinds || []).filter(function(c) { return c.id !== k.id; })});
    setKindId(kinds[0].id);
    setDraft(null);
  }

  function addMilestone() {
    if (!newM.daysOut || !newM.label) return;
    var updated = cur.milestones.concat([{daysOut: parseInt(newM.daysOut), label: newM.label}]);
    updated.sort(function(a,b) { return b.daysOut - a.daysOut; });
    edit("milestones", updated);
    setNewM({daysOut: "", label: ""});
  }

  var edited = !k.custom && ((settings.kindOverrides || {})[k.id] || (settings.milestoneTemplates || {})[k.id]);
  var shipped = shippedKind(k.id);

  return (
    <div className="sheet p-5 space-y-5">
      <div>
        <h3 className="text-xl font-bold text-gray-900">Event templates</h3>
        <p className="text-sm text-gray-600 mt-1">{tpl.simple
          ? "What a new event starts with. Requirements are different in every state and change each year, so change these to match yours, or save your own version."
          : "What a new " + tpl.words.event + " starts with: its list, checklist and the run-up Prova suggests. Edit them, or save your own version."}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {kinds.map(function(x) {
          return (<button key={x.id} type="button" onClick={function(){pick(x.id)}} aria-pressed={k.id === x.id} className={"px-3 py-1.5 text-sm border " + (k.id === x.id ? "bg-indigo-600 text-white border-gray-900 font-bold" : "bg-white text-gray-700 border-gray-300 hover:border-gray-900")}>{x.label}{x.custom ? " (yours)" : ""}</button>);
        })}
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="space-y-2">
          <h4 className="caps text-gray-600">{k.repLabel}: starting list</h4>
          <LineList label="Item" value={cur.starterItems} onChange={function(v){edit("starterItems", v)}} placeholder={k.freePlaceholder} />
        </div>
        <div className="space-y-2">
          <h4 className="caps text-gray-600">{tpl.simple ? "To-do list" : "Prep checklist"}</h4>
          <LineList label="Task" value={cur.checklist} onChange={function(v){edit("checklist", v)}} placeholder="Add a task..." />
        </div>
      </div>
      <div className="space-y-2">
        <h4 className="caps text-gray-600">{tpl.simple ? "Steps leading up to it" : "Suggested milestones"}</h4>
        {cur.milestones.map(function(m, i) {
          return (
            <div key={i} className="flex items-center gap-3 text-sm border-b border-gray-200 px-1 py-1.5">
              <span className="font-serif font-bold text-indigo-600 w-14 shrink-0">{m.daysOut} d</span>
              <span className="flex-1">{m.label}</span>
              <button onClick={function(){edit("milestones", cur.milestones.filter(function(_, j){return j !== i}))}} className="text-gray-400 hover:text-red-600" aria-label={"Remove " + m.label}>&times;</button>
            </div>
          );
        })}
        <div className="flex gap-2 flex-wrap items-end pt-1">
          <div style={{width: 110}}><Inp label="Days before" type="number" value={newM.daysOut} onChange={function(e){setNewM({...newM, daysOut: e.target.value})}} placeholder="14" /></div>
          <div className="flex-1 min-w-40"><Inp label="What" value={newM.label} onChange={function(e){setNewM({...newM, label: e.target.value})}} placeholder="Play it for a friend" /></div>
          <Btn variant="secondary" onClick={addMilestone} disabled={!newM.daysOut || !newM.label}>Add</Btn>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3 border-t border-gray-200 pt-4">
        <Btn onClick={function(){write(k.id)}} disabled={!draft}>Save changes</Btn>
        {saved && !draft && <span className="text-sm text-emerald-700 font-bold">Saved</span>}
        {edited && shipped && <Btn variant="ghost" onClick={reset}>Back to Prova's version</Btn>}
        {k.custom && <Btn variant="danger" onClick={removeKind}>Remove this template</Btn>}
      </div>
      <div className="flex flex-wrap items-end gap-2 border-t border-gray-200 pt-4">
        <div className="flex-1 min-w-52"><Inp label="Save as a template of your own" value={copyName} onChange={function(e){setCopyName(e.target.value)}} placeholder={tpl.simple ? "e.g. Texas All-State 2027" : "e.g. Section violin, 2026 list"} /></div>
        <Btn variant="secondary" onClick={saveCopy} disabled={!copyName.trim()}>Save as new</Btn>
      </div>
    </div>
  );
}

export function SettingsPanel(props) {
  var settings = props.settings;
  var onUpdate = props.onUpdate;
  var userId = props.userId;
  var [et, setEt] = useState(settings.itemTimerMins);
  var [st, setSt] = useState(settings.sessionTimerMins);
  var [saved, setSaved] = useState(false);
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
    onUpdate({...settings, itemTimerMins: parseInt(et) || 20, sessionTimerMins: parseInt(st) || 120});
    setSaved(true);
    setTimeout(function() { setSaved(false); }, 2000);
  }

  return (
    <div className="space-y-6">
      <TemplatesEditor settings={settings} template={props.template} onUpdate={onUpdate} />
      <div className="sheet p-5 space-y-4">
        <h3 className="text-xl font-bold text-gray-900">Practice timers</h3>
        <div className="grid grid-cols-2 gap-4">
          <Inp label="One piece (minutes)" type="number" value={et} onChange={function(e){setEt(e.target.value)}} min={1} />
          <Inp label="Whole session (minutes)" type="number" value={st} onChange={function(e){setSt(e.target.value)}} min={1} />
        </div>
        <div className="flex items-center gap-3">
          <Btn onClick={save}>Save timers</Btn>
          {saved && <span className="text-sm text-emerald-700 font-bold">Saved</span>}
        </div>
      </div>
      <div className="sheet p-5 space-y-4">
        <h3 className="text-xl font-bold text-gray-900">Notifications</h3>
        <p className="text-sm text-gray-600">Reminders on your phone for upcoming dates and milestones.</p>
        {!pushSupported ? (
          <div className="text-sm text-gray-500">
            <p>Push notifications aren't available in this browser.</p>
            <p className="text-xs mt-1">On iPhone: tap Share, then "Add to Home Screen" first, then turn notifications on here.</p>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-gray-800">{pushEnabled ? "Notifications on" : "Notifications off"}</p>
              <p className="text-xs text-gray-500">{pushEnabled ? "You'll get daily reminders for milestones and dates" : "Turn on to get reminders on your phone"}</p>
            </div>
            <button onClick={togglePush} disabled={pushLoading} role="switch" aria-checked={pushEnabled} aria-label="Notifications"
              className={"relative inline-flex h-7 w-12 items-center border border-gray-900 transition-colors " + (pushEnabled ? "bg-indigo-600" : "bg-gray-200")}>
              <span className={"inline-block h-5 w-5 transform bg-white border border-gray-900 transition-transform " + (pushEnabled ? "translate-x-6" : "translate-x-0.5")} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function PrepCard(props) {
  var a = props.event;
  var readiness = props.readiness || {};
  var onSave = props.onSave;
  var t = getKind(a);
  var d = daysUntil(a.date);
  var [open, setOpen] = useState(false);
  var ex = a.items || [];
  var readyPct = ex.length ? Math.round(ex.reduce(function(sum, e) { return sum + (RVAL[readiness[normItem(e)] || "Not Started"] || 0); }, 0) / (ex.length * 4) * 100) : 0;
  var list = a.checklist || [];
  var doneCount = list.filter(function(c) { return c.done; }).length;
  var deadlines = detailDeadlines(a).filter(function(x) { return daysUntil(x.date) >= 0; }).sort(function(x, y) { return x.date < y.date ? -1 : 1; });
  var textDetails = t.details.filter(function(f) { return f.type !== "date" && (a.details || {})[f.key]; });

  function toggle(id) {
    onSave({...a, checklist: list.map(function(c) { return c.id === id ? {...c, done: !c.done} : c; })}, {quiet: true});
  }

  return (
    <div className="sheet p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <KindChip event={a} short />
            {a.stage && <span className="text-xs text-gray-400">{a.stage}</span>}
          </div>
          <h3 className="font-serif font-semibold text-gray-900 mt-1">{a.title}</h3>
          <p className="text-xs text-gray-500">{a.date ? fmtDate(a.date) : "No date yet"}{a.location ? " · " + a.location : ""}</p>
        </div>
        <div className="text-right shrink-0">
          {a.date && d >= 0 ? (
            <><div className={"font-serif text-2xl font-semibold leading-none " + (d <= 7 ? "text-red-700" : "text-gray-900")}>{d === 0 ? "Today" : d}</div>{d > 0 && <div className="text-xs text-gray-400">day{d !== 1 ? "s" : ""} to go</div>}</>
          ) : (<Badge event={a} />)}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <div className="flex justify-between text-xs text-gray-500 mb-1"><span>Readiness</span><span>{ex.length ? readyPct + "%" : "nothing listed yet"}</span></div>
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

export function PrepPlanner(props) {
  var events = props.events;
  var readiness = props.readiness;
  var onSetReadiness = props.onSetReadiness;
  var practiceLog = props.practiceLog;
  var settings = props.settings;
  var onSwitchTab = props.onSwitchTab;
  var onUnifyItem = props.onUnifyItem;
  var onSaveEvent = props.onSaveEvent;
  var milestonesList = props.milestones || [];
  var [typeFilter, setTypeFilter] = useState("all");

  var allActive = events.filter(isActive);
  var typesPresent = [];
  allActive.forEach(function(a) { var id = getKind(a).id; if (typesPresent.indexOf(id) < 0) typesPresent.push(id); });
  var tpl = props.template;
  var activeFilter = typesPresent.indexOf(typeFilter) >= 0 ? typeFilter : "all";
  var active = activeFilter === "all" ? allActive : allActive.filter(function(a) { return getKind(a).id === activeFilter; });

  var itemMap = useMemo(function() {
    var map = {};
    active.forEach(function(a) {
      (a.items || []).forEach(function(e) {
        var key = normItem(e);
        if (!map[key]) map[key] = {key: key, label: itemLabel(e), events: [], itemIds: []};
        map[key].events.push({id: a.id, perf: a, title: getShortName(a), date: a.date, daysLeft: daysUntil(a.date)});
        map[key].itemIds.push(e.id);
      });
    });
    return map;
  }, [events, activeFilter]);

  var scored = useMemo(function() {
    return Object.values(itemMap).map(function(ex) {
      var closestDays = Math.min.apply(null, ex.events.map(function(a){return a.daysLeft}));
      var n = ex.events.length;
      var rLevel = readiness[ex.key] || "Not Started";
      var score = Math.max(0, closestDays) + (RVAL[rLevel] * 15) + (n * -20);
      return {...ex, closestDays: closestDays, numEvents: n, readinessLevel: rLevel, score: score};
    }).sort(function(a,b){return a.score - b.score});
  }, [itemMap, readiness]);

  var practiceTotals = useMemo(function() {
    var t = {};
    // Build a lookup from itemId → normKey
    var excNormMap = {};
    events.forEach(function(a) {
      (a.items || []).forEach(function(e) {
        excNormMap[e.id] = normItem(e);
      });
    });
    practiceLog.forEach(function(p) {
      var key = excNormMap[p.itemId];
      if (!key) return;
      t[key] = (t[key] || 0) + p.minutes;
    });
    return t;
  }, [practiceLog, events]);

  var practiceByItem = useMemo(function() {
    var map = {};
    // Build a lookup from itemId → normKey
    var excNormMap = {};
    events.forEach(function(a) {
      (a.items || []).forEach(function(e) {
        excNormMap[e.id] = normItem(e);
      });
    });
    practiceLog.forEach(function(p) {
      var key = excNormMap[p.itemId];
      if (!key) return;
      if (!map[key]) map[key] = [];
      map[key].push(p);
    });
    return map;
  }, [practiceLog, events]);

  var thisWeek = scored.filter(function(e){return e.closestDays <= 7});
  var nextWeeks = scored.filter(function(e){return e.closestDays > 7 && e.closestDays <= 21});
  var later = scored.filter(function(e){return e.closestDays > 21});
  var highROI = scored.filter(function(e){return e.numEvents >= 2});

  function ExRow(rowProps) {
    var ex = rowProps.ex;
    var practiced = practiceTotals[ex.key] || 0;
    var sessions = practiceByItem[ex.key] || [];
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
              {ex.events.map(function(a, i) {
                return (<EventTag key={i} event={a.perf} suffix={a.daysLeft === Infinity ? "" : " (" + (a.daysLeft < 0 ? "past" : a.daysLeft === 0 ? "today" : a.daysLeft + "d") + ")"} />);
              })}
            </div>
          </div>
          <div className="flex flex-col items-end gap-1 shrink-0">
            {ex.numEvents > 1 && (<span className="text-xs bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-full font-medium">x{ex.numEvents} programs</span>)}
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
            <span className="text-lg shrink-0"></span>
            <div className="relative">
              <div className="absolute -left-1 top-1.5 w-2 h-2 bg-amber-50 border-l border-b border-amber-200 rotate-45 -ml-1.5" />
              <p className="text-xs text-amber-800 italic relative z-10">{nudgeMsg}</p>
            </div>
          </div>
        )}
        <div className="flex items-center gap-1 flex-wrap">
          <span className="caps text-gray-500 mr-1">How ready?</span>
          {READINESS.map(function(r, ri) {
            var on = ex.readinessLevel === r;
            return (
              <button key={r} onClick={function(){onSetReadiness(ex.key, r)}} aria-pressed={on} title={readinessWord(r, tpl)} className={"inline-flex items-baseline gap-1 px-2 py-1 border transition-colors " + (on ? "border-gray-900 bg-white" : "border-transparent text-gray-400 hover:border-gray-300")}>
                <span className={"dyn text-sm " + (on ? "text-indigo-600" : "")}>{DYNAMICS[ri]}</span>
                {on && <span className="text-xs text-gray-700">{readinessWord(r, tpl)}</span>}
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
              {noteOpen ? "hide" : "notes"}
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

  // Find fuzzy near-matches across events that aren't already unified
  var fuzzyOverlaps = useMemo(function() {
    var allItems = [];
    active.forEach(function(a) {
      (a.items || []).forEach(function(e) {
        allItems.push({...e, _eventId: a.id, _title: a.title, _shortName: getShortName(a)});
      });
    });
    var pairs = [];
    var seen = {};
    for (var i = 0; i < allItems.length; i++) {
      for (var j = i + 1; j < allItems.length; j++) {
        var a = allItems[i];
        var b = allItems[j];
        if (a._eventId === b._eventId) continue;
        if (normItem(a) === normItem(b)) continue; // Already unified
        var overlap = wordOverlap(itemCore(a), itemCore(b));
        if (overlap >= 0.5) {
          var pairKey = [normItem(a), normItem(b)].sort().join("|||");
          if (seen[pairKey]) continue;
          seen[pairKey] = true;
          pairs.push({a: a, b: b, score: overlap});
        }
      }
    }
    pairs.sort(function(x, y) { return y.score - x.score; });
    return pairs;
  }, [events, activeFilter]);

  if (!allActive.length) return (<p className="text-sm text-gray-400 text-center py-8">Nothing upcoming to plan for yet.</p>);

  return (
    <div className="space-y-5">
      {typesPresent.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          <button type="button" onClick={function(){setTypeFilter("all")}} className={"text-xs px-2.5 py-1 rounded-full transition-colors " + (activeFilter === "all" ? "bg-gray-800 text-white" : "bg-white text-gray-500 ring-1 ring-inset ring-gray-200 hover:bg-gray-100")}>Everything</button>
          {typesPresent.map(function(id) {
            var t = getKind({kind: id, templateId: tpl.id});
            return (<button key={id} type="button" onClick={function(){setTypeFilter(id)}} className={"text-xs px-2.5 py-1 rounded-full transition-colors " + (activeFilter === id ? "bg-indigo-600 text-white" : "bg-white text-gray-500 ring-1 ring-inset ring-gray-200 hover:bg-gray-100")}>{t.short}</button>);
          })}
        </div>
      )}
      <RunThroughPanel events={events} milestones={milestonesList} onSwitchTab={onSwitchTab} />
      <div className="space-y-3">
        {active.slice().sort(function(a, b) { return daysUntil(a.date) - daysUntil(b.date); }).map(function(a) {
          return (<PrepCard key={a.id} event={a} readiness={readiness} onSave={onSaveEvent} />);
        })}
      </div>
      {!scored.length && (<p className="text-sm text-gray-400 text-center py-4">Add what you need to play to see what to practice first.</p>)}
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
                  {ex.numEvents > 1 && (<span className="text-xs text-emerald-600">x{ex.numEvents}</span>)}
                  <RBadge level={ex.readinessLevel} template={tpl} />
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
                      <span className="text-xs text-emerald-600 font-medium">x{ex.numEvents}</span>
                      <RBadge level={ex.readinessLevel} template={tpl} />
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
              <h4 className="text-sm font-semibold text-amber-800 text-left">Similar repertoire across performances ({fuzzyOverlaps.length})</h4>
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
                        <div className="text-sm font-medium text-gray-800">{itemLabel(pair.a)}</div>
                      </div>
                      <div className="text-gray-300 self-center text-lg">⇄</div>
                      <div className="flex-1 min-w-0">
                        <div className="text-xs text-gray-500">{pair.b._shortName}</div>
                        <div className="text-sm font-medium text-gray-800">{itemLabel(pair.b)}</div>
                      </div>
                    </div>
                    <div className="flex gap-2 justify-end flex-wrap">
                      <button onClick={function(){onUnifyItem(pair.b._eventId, pair.b.id, pair.a)}} className="text-xs bg-amber-100 text-amber-800 px-3 py-1 rounded-lg hover:bg-amber-200">
                        Use "{itemLabel(pair.a)}"
                      </button>
                      <button onClick={function(){onUnifyItem(pair.a._eventId, pair.a.id, pair.b)}} className="text-xs bg-amber-100 text-amber-800 px-3 py-1 rounded-lg hover:bg-amber-200">
                        Use "{itemLabel(pair.b)}"
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
      <Section title="This Week" sub="Performing within 7 days" color="text-red-700" items={thisWeek} />
      <Section title="Next 2-3 Weeks" sub="Performing within 21 days" color="text-amber-700" items={nextWeeks} />
      <Section title="Can Build Over Time" sub="21+ days out" color="text-gray-600" items={later} />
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
    <div className="sheet p-4 space-y-3">
      <div className="flex items-center justify-between">
        <h4 className="text-sm font-medium text-gray-700">Practice Overview</h4>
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
  var itemLabel = props.itemLabel || "";
  var minutes = props.minutes || "";
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg flex flex-col overflow-hidden" style={{height: "min(520px, 75vh)"}} onClick={function(e){e.stopPropagation()}}>
        <div className="border-b border-gray-100 px-5 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-lg"></span>
            <span className="font-semibold text-gray-800 text-sm">Practice Notes</span>
          </div>
          <button onClick={onClose} className="text-gray-300 hover:text-gray-600 text-lg transition-colors">✕</button>
        </div>
        {(itemLabel || minutes) && (
          <div className="px-5 py-2 bg-gray-50 border-b border-gray-100 flex items-center gap-3">
            {itemLabel && <span className="text-sm text-indigo-700 font-medium">{itemLabel}</span>}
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
          <span className="text-gray-400">({p.short || p.title})</span>
        </div>
        <div className="flex gap-2 items-end flex-wrap">
          <div className="flex flex-col gap-1">
            <label className="text-xs text-gray-500">Minutes</label>
            <input type="number" className="border border-gray-300 rounded-lg px-2 py-1 text-sm w-20" value={editMins} onChange={function(e){setEditMins(e.target.value)}} min={1} />
          </div>
          <button onClick={function(){setNotepadOpen(true)}} className={"flex items-center gap-1 text-xs px-2 py-1 rounded-lg border transition-colors " + (editNote ? "bg-indigo-50 border-indigo-200 text-indigo-700" : "bg-gray-50 border-gray-200 text-gray-400")}>
            {editNote ? "Edit note" : "Add note"}
          </button>
          <button onClick={save} className="text-xs bg-indigo-600 text-white px-3 py-1 rounded-lg hover:bg-indigo-700">Save</button>
          <button onClick={cancel} className="text-xs text-gray-400 hover:text-gray-600 px-2 py-1">Cancel</button>
        </div>
        {notepadOpen && (
          <NotepadModal value={editNote} onChange={setEditNote} onClose={function(){setNotepadOpen(false)}} itemLabel={p.label} minutes={String(editMins)} />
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
          <span className="text-gray-400 ml-2">({p.short || p.title})</span>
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

export function PracticeTab(props) {
  var events = props.events;
  var practiceLog = props.practiceLog;
  var onAdd = props.onAdd;
  var onDelete = props.onDelete;
  var onUpdate = props.onUpdate;
  var settings = props.settings;

  // Consolidate overlapping items across events using normItem key
  var allEx = useMemo(function() {
    var map = {};
    events.forEach(function(a) {
      var short = getShortName(a);
      (a.items || []).forEach(function(e) {
        var key = normItem(e);
        if (!map[key]) {
          map[key] = {normKey: key, label: itemLabel(e), events: [], itemIds: []};
        }
        map[key].events.push({eventId: a.id, itemId: e.id, title: a.title, short: short});
        map[key].itemIds.push(e.id);
      });
    });
    return Object.values(map);
  }, [events]);

  var [sel, setSel] = useState("");
  var [mins, setMins] = useState("");
  var [note, setNote] = useState("");
  var [birdMsg, setBirdMsg] = useState(null);
  var [notepadOpen, setNotepadOpen] = useState(false);

  function submit() {
    if (!sel || !mins) return;
    var ex = allEx.find(function(e){return e.normKey === sel});
    if (!ex) return;
    // Pick the first event as the "primary" for the DB record, but store normKey for cross-event matching
    var primary = ex.events[0];
    var shortNames = ex.events.map(function(a){return a.short}).filter(function(v,i,arr){return arr.indexOf(v)===i}).join(", ");
    onAdd({id: gid(), itemId: primary.itemId, eventId: primary.eventId, label: ex.label, title: primary.title, short: shortNames, minutes: parseInt(mins, 10), note: note, date: localDateStr()});
    setMins("");
    setNote("");
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <TimerWidget defaultMins={settings.itemTimerMins} mode="item" onComplete={function(){setBirdMsg("Time to move on! ")}} />
        <TimerWidget defaultMins={settings.sessionTimerMins} mode="session" onComplete={function(){setBirdMsg("Time to stop! Great work today. ")}} />
      </div>
      {birdMsg && (<BirdPopup message={birdMsg} onClose={function(){setBirdMsg(null)}} />)}
      <PracticeChart practiceLog={practiceLog} />
      <div className="sheet p-4 space-y-3">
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
                    var names = e.events.map(function(a){return a.short}).filter(function(v,i,arr){return arr.indexOf(v)===i}).join(", ");
                    return (<option key={e.normKey} value={e.normKey}>{names}: {e.label}{e.events.length > 1 ? " (" + e.events.length + " programs)" : ""}</option>);
                  })}
                </select>
              </div>
              <Inp label="Minutes" type="number" value={mins} onChange={function(e){setMins(e.target.value)}} placeholder="30" style={{width:80}} />
              <Btn onClick={submit} disabled={!sel || !mins}>Log</Btn>
            </div>
            {(function() {
              var selEx = sel ? allEx.find(function(e){return e.normKey === sel}) : null;
              if (!selEx || selEx.events.length <= 1) return null;
              return (
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs text-emerald-700 font-medium">✓ Counts for:</span>
                  {selEx.events.map(function(a, i) {
                    return (<span key={i} className="text-xs bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-full border border-emerald-200">{a.short}</span>);
                  })}
                </div>
              );
            })()}
            <div className="flex items-start gap-2">
              <button onClick={function(){setNotepadOpen(true)}} className={"flex items-center gap-2 text-sm px-3 py-2 rounded-lg border transition-colors w-full text-left " + (note ? "bg-indigo-50 border-indigo-200 text-indigo-800" : "bg-gray-50 border-gray-200 text-gray-400 hover:bg-gray-100 hover:text-gray-600")}>
                <span></span>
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
        var label = selEx ? selEx.events.map(function(a){return a.short}).filter(function(v,i,arr){return arr.indexOf(v)===i}).join(", ") + ": " + selEx.label : "";
        return <NotepadModal value={note} onChange={setNote} onClose={function(){setNotepadOpen(false)}} itemLabel={label} minutes={mins} />;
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
            // Build a lookup from itemId → normKey
            var excNormMap = {};
            events.forEach(function(a) {
              (a.items || []).forEach(function(e) {
                excNormMap[e.id] = normItem(e);
              });
            });
            // Group practice log by normalized item key
            var grouped = {};
            practiceLog.forEach(function(p) {
              var nk = excNormMap[p.itemId] || p.itemId;
              if (!grouped[nk]) grouped[nk] = {label: p.label, titles: {}, minutes: 0};
              grouped[nk].minutes += p.minutes;
              var orchName = p.short || p.title;
              if (orchName) grouped[nk].titles[orchName] = true;
            });
            // Also add titles from current event data for overlapping items
            allEx.forEach(function(ex) {
              if (grouped[ex.normKey]) {
                ex.events.forEach(function(a) { grouped[ex.normKey].titles[a.short] = true; });
              }
            });
            return Object.values(grouped).sort(function(a,b){return b.minutes - a.minutes}).map(function(s, i) {
              var orchList = Object.keys(s.titles).join(", ");
              return (
                <div key={i} className="flex justify-between text-sm bg-gray-50 rounded-lg px-3 py-2">
                  <span>{s.label} <span className="text-gray-400">({orchList})</span>{Object.keys(s.titles).length > 1 && <span className="text-emerald-600 text-xs ml-1 font-medium">×{Object.keys(s.titles).length}</span>}</span>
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

export function ConductorAvatar(props) {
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

export function ConductorChat(props) {
  var coach = props.template.coach;
  var events = props.events;
  var practiceLog = props.practiceLog;
  var readiness = props.readiness;
  var [open, setOpen] = useState(false);
  var messages = props.messages;
  var setMessages = props.onSetMessages;
  var [input, setInput] = useState("");
  var [loading, setLoading] = useState(false);
  var messagesEndRef = useRef(null);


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
    var active = events.filter(isActive);
    var lines = ["UPCOMING EVENTS:"];
    if (active.length === 0) lines.push("Nothing upcoming.");
    active.forEach(function(a) {
      var d = daysUntil(a.date);
      var t = getKind(a);
      lines.push("", "- [" + kindLabel(a) + "] " + a.title + " (" + getShortName(a) + "), " + (a.date ? fmtDate(a.date) + " (" + (d > 0 ? d + " days away" : d === 0 ? "today" : "past") + ")" : "no date set") + ". Status: " + a.status);
      lines.push("  This is " + t.coachFocus + ".");
      if (a.stage) lines.push("  " + t.roundLabel + ": " + a.stage);
      t.details.forEach(function(f) { if ((a.details || {})[f.key]) lines.push("  " + f.label + ": " + (f.type === "date" ? fmtDate(a.details[f.key]) : a.details[f.key])); });
      var todo = (a.checklist || []).filter(function(c) { return !c.done; }).map(function(c) { return c.label; });
      if (todo.length) lines.push("  Still to do: " + todo.join("; "));
      if (a.notes) lines.push("  Notes: " + a.notes);
      if (a.items && a.items.length > 0) {
        lines.push("  " + t.repLabel + ":");
        a.items.forEach(function(e) {
          var key = normItem(e);
          var rLevel = (readiness || {})[key] || "Not Started";
          lines.push("    · " + itemLabel(e) + " — Readiness: " + rLevel);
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
      var systemPrompt = "You are " + coach.name + ", a warm, wise performance coach for musicians, embedded in Prova, a prep app for musicians. Think of yourself as a favorite teacher who has prepared students for hundreds of auditions, competitions, concerts and exams.\n\nHow to speak: " + coach.tone + "\n\nHere is the musician's current data:\n\n" + context + "\n\nEach event is labeled with its kind. Tailor your advice to that kind of event. If they are preparing for several at once, help them balance.\n\nAlways:\n- Be encouraging, but honest\n- Be specific: reference their actual material, deadlines, checklist items and notes by name\n- Keep responses concise (2-3 short paragraphs at most)\n\nYou can:\n1. Synthesize their practice notes and give actionable feedback\n2. Suggest what to focus on based on deadlines and readiness\n3. Give specific technical and musical tips for their material\n4. Help with performance nerves and mental preparation";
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

  var quickPrompts = coach.prompts.map(function(text) { return {text: text}; });

  return (
    <>
      <div className="fixed bottom-5 right-5 z-40">
        <button onClick={function(){setOpen(!open)}} className={"key " + (open ? "key-secondary" : "key-primary")} aria-expanded={open} aria-label={open ? "Close the coach" : "Ask " + coach.name}>
          {open ? "Close" : (<><Glyph name="hairpin" size={16} /> Ask {coach.name === "Coach" ? "the coach" : coach.name}</>)}
        </button>
      </div>
      {open && (<div className="fixed inset-0 z-30" onClick={function(){setOpen(false)}} />)}
      {open && (
        <div className="fixed bottom-20 right-3 sm:right-5 z-40 w-[calc(100vw-1.5rem)] max-w-96 bg-white border-2 border-gray-900 shadow-2xl flex flex-col" style={{height: 500, maxHeight: "72vh"}} onClick={function(e){e.stopPropagation()}}>
          <div className="bg-indigo-600 text-white px-4 py-3 flex items-center gap-3 border-b-2 border-gray-900">
            <div className="flex-1">
              <div className="font-serif font-bold text-base">{coach.name}</div>
              <div className="text-xs text-indigo-200">{loading ? "Thinking…" : "Your practice coach"}</div>
            </div>
            {messages.length > 0 && (<button onClick={function(){setMessages([])}} className="text-indigo-200 hover:text-white text-xs px-2 py-1 rounded hover:bg-white hover:bg-opacity-20 transition-colors" title="Start fresh">New chat</button>)}
          </div>
          <div className="flex-1 overflow-y-auto p-3 space-y-3" style={{minHeight: 0}}>
            {messages.length === 0 && (
              <div className="space-y-3">
                <div className="flex gap-2 items-start">
                  
                  <div className="bg-indigo-50 rounded-xl rounded-tl-sm px-3 py-2 text-sm text-gray-800">
                    <p className="font-medium">{getGreeting()}</p>
                    <p className="text-xs mt-1 text-gray-500">I know what you're preparing for, your repertoire, and your practice history. </p>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-1.5 px-1">
                  {quickPrompts.map(function(q) {
                    return (<button key={q.text} onClick={function(){send(q.text)}} className="flex items-center gap-1.5 text-left text-xs bg-gray-50 hover:bg-indigo-50 text-gray-600 hover:text-indigo-700 rounded-lg px-2.5 py-2 transition-colors border border-gray-100 hover:border-indigo-200"><span>{q.text}</span></button>);
                  })}
                </div>
              </div>
            )}
            {messages.map(function(m, i) {
              var isUser = m.role === "user";
              return (
                <div key={i} className={"flex gap-2 " + (isUser ? "justify-end" : "justify-start")}>
                  
                  <div className={(isUser ? "bg-indigo-600 text-white rounded-xl rounded-tr-sm" : "bg-gray-50 text-gray-800 border border-gray-100 rounded-xl rounded-tl-sm") + " px-3 py-2 max-w-[80%] text-sm whitespace-pre-wrap"}>{m.content}</div>
                </div>
              );
            })}
            {loading && (
              <div className="flex gap-2 justify-start">
                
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
              <button onClick={function(){send()}} disabled={loading || !input.trim()} className="bg-indigo-600 text-white w-10 h-10 rounded-xl flex items-center justify-center text-sm font-medium hover:from-indigo-700 hover:to-purple-700 transition-colors disabled:opacity-40">↑</button>
            </div>
            {!API_KEY && (<p className="text-xs text-red-400 mt-1.5 text-center">The coach isn't switched on for this site yet.</p>)}
          </div>
        </div>
      )}
    </>
  );
}

export function ReflectionsTab(props) {
  var events = props.events;
  var reflections = props.reflections;
  var onSave = props.onSave;

  var completed = events.filter(function(a) { return !isActive(a); });
  var upcoming = events.filter(isActive);
  function fieldsFor(id) { return reflectionFields(events.find(function(a) { return a.id === id; })); }

  var [selectedId, setSelectedId] = useState(null);
  var [editing, setEditing] = useState(null);

  function startReflection(eventId) {
    var existing = reflections[eventId] || {};
    setSelectedId(eventId);
    var draft = {...existing};
    fieldsFor(eventId).forEach(function(f) { draft[f.key] = existing[f.key] || ""; });
    setEditing(draft);
  }

  function updateField(key, value) { setEditing(function(prev) { return {...prev, [key]: value}; }); }
  function save() { if (!selectedId || !editing) return; onSave(selectedId, editing); setSelectedId(null); setEditing(null); }
  function cancel() { setSelectedId(null); setEditing(null); }
  function hasReflection(id) { var r = reflections[id]; if (!r) return false; return fieldsFor(id).some(function(f) { return r[f.key] && r[f.key].trim(); }); }
  function filledCount(id) { var r = reflections[id]; if (!r) return 0; return fieldsFor(id).filter(function(f) { return r[f.key] && r[f.key].trim(); }).length; }

  if (selectedId && editing) {
    var aud = events.find(function(a) { return a.id === selectedId; });
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            {aud && <KindChip event={aud} short className="mb-1" />}
            <h3 className="font-semibold text-gray-900">{aud ? aud.title : "Performance"}</h3>
            <p className="text-xs text-gray-400">{aud ? fmtDate(aud.date) : ""}{aud && aud.stage ? " · " + aud.stage : ""}</p>
          </div>
          <Btn variant="ghost" onClick={cancel} className="text-xs">← Back</Btn>
        </div>
        <div className="space-y-3">
          {fieldsFor(selectedId).map(function(f) {
            return (
              <div key={f.key} className="sheet overflow-hidden">
                <div className="px-4 py-2 bg-gray-50 border-b border-gray-100"><span className="text-sm font-medium text-gray-700">{f.label}</span></div>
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
              <div key={a.id} className="sheet p-4">
                <div className="flex items-start justify-between">
                  <div>
                    <KindChip event={a} short />
                    <h3 className="font-medium text-gray-900 mt-1">{a.title} <span className="text-sm font-normal text-gray-400">({getShortName(a)})</span></h3>
                    <p className="text-xs text-gray-400 mt-0.5">{fmtDate(a.date)}{a.stage ? " · " + a.stage : ""}</p>
                  </div>
                  <Badge event={a} />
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
                      return <span key={f.key} className="text-xs bg-indigo-50 text-indigo-600 px-2 py-0.5 rounded-full">{f.label}</span>;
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
                <div><span className="text-sm text-gray-500">{a.title}</span><span className="text-xs text-gray-400 ml-2">{fmtDate(a.date)}</span></div>
                <Badge event={a} />
              </div>
            );
          })}
        </div>
      )}
      {completed.length === 0 && upcoming.length === 0 && (<p className="text-sm text-gray-400 text-center py-8">Nothing here yet. Reflections appear once you've performed.</p>)}
    </div>
  );
}

// Shrink a chosen picture to a small square JPEG so it is quick to load.
function squarePhoto(file, size, quality) {
  return new Promise(function(resolve, reject) {
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function() {
      var side = Math.min(img.naturalWidth, img.naturalHeight);
      var canvas = document.createElement("canvas");
      canvas.width = size; canvas.height = size;
      var ctx = canvas.getContext("2d");
      ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/jpeg", quality));
    };
    img.onerror = function() { URL.revokeObjectURL(url); reject(new Error("That file isn't a picture Prova can read.")); };
    img.src = url;
  });
}

export function ProfileTab(props) {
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
    photo: (profile && profile.photo) || "",
  });
  var [saved, setSaved] = useState(false);
  var [showAvatarPicker, setShowAvatarPicker] = useState(false);
  var [photoBusy, setPhotoBusy] = useState(false);
  var [photoErr, setPhotoErr] = useState("");
  var fileRef = useRef(null);

  function update(key, val) { setF(function(prev) { return {...prev, [key]: val}; }); setSaved(false); }

  function save() {
    onSave(f);
    setSaved(true);
    setTimeout(function() { setSaved(false); }, 2000);
  }

  async function choosePhoto(e) {
    var file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    setPhotoErr("");
    setPhotoBusy(true);
    try {
      var photo;
      try {
        // Store the picture as a file when the server can take it...
        var res = await callApi("/api/studio", {action: "avatar", image: await squarePhoto(file, 320, 0.85)});
        photo = res.url;
      } catch (uploadErr) {
        // ...otherwise keep a small copy with the profile itself.
        console.log("Photo upload unavailable, keeping a small copy:", uploadErr.message);
        photo = await squarePhoto(file, 128, 0.8);
      }
      setF(function(prev) { return {...prev, photo: photo}; });
      setSaved(false);
      setShowAvatarPicker(false);
    } catch (err) {
      setPhotoErr(err.message || "Couldn't use that picture.");
    }
    setPhotoBusy(false);
  }

  var selectedComposer = COMPOSER_AVATARS.find(function(c) { return c.id === f.avatarId; }) || null;
  var simple = props.template && props.template.simple;

  return (
    <div className="space-y-5">
      <div className="sheet p-5 sm:p-6 space-y-5">
        <div className="flex items-center gap-4 flex-wrap">
          <Avatar value={f.photo || f.avatarId} name={f.firstName} size={84} />
          <div className="space-y-2">
            <p className="text-sm text-gray-600">{f.photo ? "Your photo" : selectedComposer ? "Avatar: " + selectedComposer.name : "Add a photo of yourself, or pick a composer."}</p>
            <div className="flex flex-wrap gap-2">
              <Btn variant="secondary" onClick={function(){fileRef.current && fileRef.current.click()}} disabled={photoBusy}>{photoBusy ? "Adding…" : f.photo ? "Change photo" : "Upload a photo"}</Btn>
              <Btn variant="secondary" onClick={function(){setShowAvatarPicker(!showAvatarPicker)}}>Choose a composer</Btn>
              {f.photo && <Btn variant="ghost" onClick={function(){update("photo", "")}}>Remove photo</Btn>}
            </div>
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={choosePhoto} aria-label="Upload a profile photo" />
            {photoErr && <p className="text-sm text-red-600">{photoErr}</p>}
          </div>
        </div>
        {showAvatarPicker && (
          <div className="border border-gray-300 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="caps text-gray-600">Choose your composer</h4>
              <button onClick={function(){setShowAvatarPicker(false)}} className="text-gray-500 hover:text-gray-900 text-sm" aria-label="Close">✕</button>
            </div>
            <div className="grid grid-cols-4 sm:grid-cols-6 gap-3">
              {COMPOSER_AVATARS.map(function(c) {
                var isSelected = !f.photo && f.avatarId === c.id;
                return (
                  <button key={c.id} onClick={function(){setF(function(prev){return {...prev, avatarId: c.id, photo: ""}}); setSaved(false); setShowAvatarPicker(false)}} aria-pressed={isSelected} className={"flex flex-col items-center gap-1 p-2 border transition-colors " + (isSelected ? "border-gray-900 bg-indigo-50" : "border-transparent hover:border-gray-300")}>
                    <ComposerAvatarSVG composer={c} size={48} />
                    <span className="text-xs text-gray-600 leading-tight text-center">{c.name}</span>
                  </button>
                );
              })}
            </div>
            {f.avatarId && (<button onClick={function(){update("avatarId", "")}} className="text-sm text-gray-500 underline underline-offset-2 hover:text-red-600">Remove avatar</button>)}
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Inp label="First name" value={f.firstName} onChange={function(e){update("firstName", e.target.value)}} />
          <Inp label="Last name" value={f.lastName} onChange={function(e){update("lastName", e.target.value)}} />
          <Sel label="Instrument" value={f.instrument} onChange={function(e){update("instrument", e.target.value)}} options={[{value: "", label: "Select..."}].concat(INSTRUMENTS)} />
          {!simple && <Inp label="Birthday" type="date" value={f.birthday} onChange={function(e){update("birthday", e.target.value)}} />}
          <Inp label={simple ? "Teacher or director" : "Teacher / mentor"} value={f.teacher} onChange={function(e){update("teacher", e.target.value)}} />
          <Inp label={simple ? "School / ensemble" : "School / ensemble"} value={f.currentEnsemble} onChange={function(e){update("currentEnsemble", e.target.value)}} />
          <Inp label="Years playing" type="number" value={f.yearsPlaying} onChange={function(e){update("yearsPlaying", e.target.value)}} />
        </div>
        <div className="flex flex-col gap-1">
          <label className="caps text-gray-600">{simple ? "My goals" : "About / goals"}</label>
          <textarea className="field resize-none leading-relaxed" rows={3} value={f.bio} onChange={function(e){update("bio", e.target.value)}} placeholder="What you're working toward..." />
        </div>
        <div className="flex items-center gap-3">
          <Btn onClick={save}>Save profile</Btn>
          {saved && <span className="text-sm text-emerald-700 font-bold">Saved</span>}
        </div>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════
// ═══ FRIENDS TAB ═════════════════════════════════════
// ══════════════════════════════════════════════════════

var QUICK_ENCOURAGEMENTS = [
  "You've got this! ",
  "Break a leg! ",
  "Rooting for you! ",
  "Go nail it! ",
  "Sending good vibes! ",
  "You're ready! ",
  "Proud of your work! ",
  "Brava/Bravo! ",
];

export function FriendsTab(props) {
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

  function eventText(evt) {
    var d = evt.event_data || {};
    var name = evt.user_id === userId ? "You" : getFriendName(evt.user_id);
    switch(evt.event_type) {
      case "practice":
        return name + " practiced " + (d.label || "something") + " for " + minsToHM(d.minutes || 0);
      case "event_added":
        return name + " added " + (d.kindLabel ? "a new " + d.kindLabel.toLowerCase() : "an event") + ": " + (d.title || "");
      case "event_status":
        return name + "'s " + (d.title || "performance") + " is now: " + (d.status || "");
      case "milestone_complete":
        return name + " completed a milestone: " + (d.label || "");
      case "reflection":
        return name + " wrote a reflection for " + (d.title || "a performance");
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
              <p className="text-4xl mb-2"></p>
              <p className="text-sm text-gray-500">No activity yet! Add some friends to see what everyone's working on.</p>
            </div>
          ) : (
            activityFeed.map(function(evt) {
              var isMe = evt.user_id === userId;
              var avatarId = isMe ? (userSettings && userSettings.profile && (userSettings.profile.photo || userSettings.profile.avatarId)) : getFriendAvatarId(evt.user_id);
              return (
                <div key={evt.id} className="bg-white border border-gray-200 rounded-lg p-3 flex items-start gap-3">
                  <Avatar value={avatarId} size={32} />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-gray-800">{eventText(evt)}</p>
                    <p className="text-xs text-gray-400 mt-0.5">{timeAgo(evt.created_at)}</p>
                  </div>
                  {!isMe && (
                    <button onClick={function(){setComposeFor(evt.user_id); setSubTab("messages")}} className="text-xs text-indigo-500 hover:text-indigo-700 shrink-0" title="Send encouragement">
                      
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
          <div className="sheet p-4 space-y-3">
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
              <h4 className="text-sm font-semibold text-amber-700">Friend Requests ({pendingReceived.length})</h4>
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
            <h4 className="text-sm font-semibold text-gray-700">Your Friends ({acceptedFriends.length})</h4>
            {acceptedFriends.length === 0 ? (
              <p className="text-sm text-gray-400 text-center py-4">No friends yet! Search above to add someone.</p>
            ) : (
              acceptedFriends.map(function(s) {
                var fid = s.requester_id === userId ? s.recipient_id : s.requester_id;
                var profile = friendProfiles[fid];
                var avatarId = profile && profile.avatar_id;
                return (
                  <div key={s.id} className="sheet p-4 flex items-center gap-3">
                    <Avatar value={avatarId} name={profile && (profile.display_name || profile.email)} size={48} />
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-gray-900">{getFriendName(fid)}</p>
                      {profile && profile.instrument && <p className="text-xs text-gray-400">{profile.instrument}</p>}
                      {profile && profile.email && <p className="text-xs text-gray-300">{profile.email}</p>}
                    </div>
                    <div className="flex gap-2 shrink-0">
                      <button onClick={function(){setComposeFor(fid); setSubTab("messages")}} className="text-xs bg-indigo-50 text-indigo-600 px-3 py-1.5 rounded-lg hover:bg-indigo-100" title="Send encouragement">
                        Encourage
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
          <div className="sheet p-4 space-y-3">
            <h4 className="text-sm font-semibold text-gray-800">Send Encouragement</h4>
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
                      <h4 className="text-sm font-semibold text-gray-700">Received</h4>
                      {unreadCount > 0 && (
                        <button onClick={doMarkAllRead} className="text-xs text-indigo-500 hover:text-indigo-700 font-medium">
                          Mark all read
                        </button>
                      )}
                    </div>
                    {received.map(function(e) {
                      var fromAvatarId = getFriendAvatarId(e.from_id);
                      return (
                        <div key={e.id} className={"border rounded-lg p-3 flex items-start gap-3 " + (e.read ? "bg-white border-gray-200" : "bg-indigo-50 border-indigo-200")} onClick={function(){if(!e.read) doMarkRead(e.id)}}>
                          <Avatar value={fromAvatarId} size={32} />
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
                    <h4 className="text-sm font-semibold text-gray-500">Sent</h4>
                    {sent.map(function(e) {
                      return (
                        <div key={e.id} className="bg-gray-50 border border-gray-100 rounded-lg p-3 flex items-start gap-3 opacity-70">
                          <div className="shrink-0 w-8 h-8 rounded-full bg-gray-200 flex items-center justify-center text-sm"></div>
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
                    <p className="text-3xl mb-2"></p>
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

