// Sharing progress: a student chooses who can see how their prep is going,
// and a teacher or parent sees the students who have chosen them.
//
// Nothing is shared until the student adds the person here and agrees to
// exactly what they will see. The student can stop sharing at any time.
//
// Stored in each person's own settings:
//   sharing: [{id, name, email, relation, consentAt}]      who can see me
//   studio:  {name, relation, invites: [{email, at}],      who I follow
//             plan: {payer: "owner", seats: null}, orgId: null}
// `plan` and `orgId` are placeholders for billing: one teacher (or parent)
// pays for their group and students never pay; orgId leaves room for a
// school-level account that several teachers belong to.

import { useState, useEffect, useCallback } from "react";
import { callApi, searchUserByEmail, searchUserByInviteCode, settingsFromStore, eventFromRow, practiceFromRow, legacyKind } from "./core/store";
import { isActive, detailDeadlines } from "./core/templates";
import { hydrateEvent, readinessPct, normItem, itemLabel, daysUntil, fmtDate, minsToHM, READINESS } from "./core/model";
import { Btn, Inp, Tag, Avatar, Dynamic, MultiRest, KindChip } from "./ui";

var SHARED = [
  "Your events and their dates",
  "What you are preparing and how ready each piece is",
  "Your to-do lists and steps",
  "How many minutes you practice",
];
var NOT_SHARED = "They can't see your notes, reflections, messages or coach chats.";

function ConsentBox(props) {
  var [agree, setAgree] = useState(false);
  var p = props.person;
  var name = p.name || p.email || "This person";
  return (
    <div className="border-2 border-gray-900 p-4 space-y-3 bg-white">
      <div className="flex items-center gap-3">
        <Avatar value={p.avatar} name={name} size={44} />
        <div>
          <p className="font-bold text-gray-900">{name}</p>
          {p.email && p.name && <p className="text-xs text-gray-500">{p.email}</p>}
        </div>
      </div>
      <div className="flex gap-2">
        {["teacher", "parent"].map(function(r) {
          return (<button key={r} type="button" onClick={function(){props.onRelation(r)}} aria-pressed={props.relation === r} className={"px-3 py-1 text-sm border " + (props.relation === r ? "bg-indigo-600 text-white border-gray-900 font-bold" : "border-gray-300 text-gray-700")}>{r === "teacher" ? "My teacher or director" : "My parent or guardian"}</button>);
        })}
      </div>
      <div>
        <p className="caps text-gray-600 mb-1">{name} will be able to see</p>
        <ul className="text-sm text-gray-800 list-disc pl-5 space-y-0.5">
          {SHARED.map(function(line) { return <li key={line}>{line}</li>; })}
        </ul>
        <p className="text-sm text-gray-600 mt-2">{NOT_SHARED} You can stop sharing at any time.</p>
      </div>
      <label className="flex items-start gap-2 text-sm font-bold text-gray-900">
        <input type="checkbox" className="mt-1" checked={agree} onChange={function(e){setAgree(e.target.checked)}} />
        <span>Yes, share my progress with {name}.</span>
      </label>
      <div className="flex gap-3">
        <Btn onClick={props.onAgree} disabled={!agree}>Start sharing</Btn>
        <Btn variant="ghost" onClick={props.onCancel}>{props.cancelLabel || "Cancel"}</Btn>
      </div>
    </div>
  );
}

// ── The student's side ─────────────────────────────────
function SharingPanel(props) {
  var settings = props.settings;
  var sharing = settings.sharing || [];
  var [query, setQuery] = useState("");
  var [found, setFound] = useState(null);
  var [relation, setRelation] = useState("teacher");
  var [err, setErr] = useState("");
  var [busy, setBusy] = useState(false);
  var [invites, setInvites] = useState([]);

  useEffect(function() {
    var off = false;
    callApi("/api/studio", {action: "invites"}).then(function(r) { if (!off) setInvites(r.invites || []); }).catch(function() {});
    return function() { off = true; };
  }, []);

  async function find() {
    var q = query.trim();
    if (!q) return;
    setErr(""); setFound(null); setBusy(true);
    try {
      var p = q.indexOf("@") >= 0 ? await searchUserByEmail(q) : await searchUserByInviteCode(q);
      if (!p) setErr("No one found with that " + (q.indexOf("@") >= 0 ? "email" : "code") + ". Check it with them.");
      else if (p.id === props.userId) setErr("That's you.");
      else if (sharing.some(function(g) { return g.id === p.id; })) setErr("You're already sharing with them.");
      else setFound({id: p.id, name: p.display_name || "", email: p.email || "", avatar: p.avatar_id || ""});
    } catch (e) { setErr(e.message || "Couldn't search right now."); }
    setBusy(false);
  }

  function grant(person, rel) {
    props.onPatch(function(s) {
      var list = (s.sharing || []).filter(function(g) { return g.id !== person.id; });
      return {...s, sharing: list.concat([{id: person.id, name: person.name, email: person.email, relation: rel, consentAt: new Date().toISOString()}])};
    });
    setFound(null); setQuery("");
  }

  function revoke(id) {
    props.onPatch(function(s) { return {...s, sharing: (s.sharing || []).filter(function(g) { return g.id !== id; })}; });
  }

  function decline(id) {
    props.onPatch(function(s) { return {...s, declinedInvites: (s.declinedInvites || []).concat([id])}; });
  }

  var pending = invites.filter(function(i) {
    return !sharing.some(function(g) { return g.id === i.id; }) && (settings.declinedInvites || []).indexOf(i.id) < 0;
  });

  return (
    <div className="sheet p-5 sm:p-6 space-y-5">
      <div>
        <h3 className="text-2xl font-bold text-gray-900">Who can see my progress</h3>
        <p className="text-sm text-gray-600 mt-1">Let a teacher, director or parent follow how your prep is going. Nobody sees anything unless you add them here.</p>
      </div>
      {pending.map(function(inv) {
        return (
          <div key={inv.id} className="space-y-2">
            <p className="caps text-indigo-600">{inv.name || inv.email} invited you to share your progress</p>
            <ConsentBox person={inv} relation={inv.relation} onRelation={function(){}} onAgree={function(){grant(inv, inv.relation)}} onCancel={function(){decline(inv.id)}} cancelLabel="No thanks" />
          </div>
        );
      })}
      {sharing.length > 0 && (
        <ul className="divide-y divide-gray-200 border-y border-gray-300">
          {sharing.map(function(g) {
            return (
              <li key={g.id} className="flex items-center gap-3 py-3">
                <div className="flex-1 min-w-0">
                  <p className="font-bold text-gray-900 truncate">{g.name || g.email}</p>
                  <p className="text-xs text-gray-500">{g.relation === "parent" ? "Parent or guardian" : "Teacher or director"} · sharing since {fmtDate((g.consentAt || "").slice(0, 10))}</p>
                </div>
                <Btn variant="danger" onClick={function(){revoke(g.id)}}>Stop sharing</Btn>
              </li>
            );
          })}
        </ul>
      )}
      {found ? (
        <ConsentBox person={found} relation={relation} onRelation={setRelation} onAgree={function(){grant(found, relation)}} onCancel={function(){setFound(null)}} />
      ) : (
        <div className="space-y-2">
          <div className="flex gap-2 items-end flex-wrap">
            <div className="flex-1 min-w-52"><Inp label="Their Prova code or email" value={query} onChange={function(e){setQuery(e.target.value)}} onKeyDown={function(e){if (e.key === "Enter") find()}} placeholder="Ask them for their code" /></div>
            <Btn variant="secondary" onClick={find} disabled={busy || !query.trim()}>{busy ? "Looking…" : "Find"}</Btn>
          </div>
          {err && <p className="text-sm text-red-600">{err}</p>}
        </div>
      )}
    </div>
  );
}

// ── The teacher's or parent's side ─────────────────────
function StudentCard(props) {
  var st = props.student;
  var [open, setOpen] = useState(false);
  var name = st.profile.display_name || "Student";
  var active = st.events.filter(isActive).sort(function(a, b) { return daysUntil(a.date) - daysUntil(b.date); });
  var weekMins = st.practice.filter(function(p) { return daysUntil(p.date) > -7; }).reduce(function(t, p) { return t + p.minutes; }, 0);
  var daysPracticed = {};
  st.practice.forEach(function(p) { if (daysUntil(p.date) > -7) daysPracticed[p.date] = true; });
  var overdue = st.milestones.filter(function(m) { return !m.completed && daysUntil(m.date) < 0; });
  var next = active[0];

  return (
    <div className="sheet">
      <button type="button" onClick={function(){setOpen(!open)}} aria-expanded={open} className="w-full text-left p-4 flex items-center gap-4">
        <Avatar value={st.profile.avatar_id} name={name} size={52} />
        <div className="flex-1 min-w-0">
          <h4 className="font-serif text-xl font-bold text-gray-900 leading-tight truncate">{name}</h4>
          <p className="text-sm text-gray-600">{[st.profile.instrument, next ? "Next: " + next.title + (next.date ? ", " + fmtDate(next.date) : "") : "Nothing upcoming"].filter(Boolean).join(" · ")}</p>
          <p className="text-xs text-gray-500 mt-0.5">{weekMins ? minsToHM(weekMins) + " practiced on " + Object.keys(daysPracticed).length + " of the last 7 days" : "No practice logged in the last 7 days"}{overdue.length ? " · " + overdue.length + " step" + (overdue.length !== 1 ? "s" : "") + " overdue" : ""}</p>
        </div>
        {next && next.date && daysUntil(next.date) >= 0 && <MultiRest days={daysUntil(next.date)} width={84} className="hidden sm:inline-flex" />}
        <span className="caps text-gray-500">{open ? "Close" : "Open"}</span>
      </button>
      {open && (
        <div className="border-t border-gray-300 p-4 space-y-5">
          {active.length === 0 && <p className="text-sm text-gray-500">Nothing upcoming yet.</p>}
          {active.map(function(ev) {
            var list = ev.checklist || [];
            var done = list.filter(function(c) { return c.done; }).length;
            var pct = readinessPct(ev, st.readiness);
            var deadlines = detailDeadlines(ev).filter(function(d) { return daysUntil(d.date) >= 0; });
            var steps = st.milestones.filter(function(m) { return !m.completed && (m.eventIds || []).indexOf(ev.id) >= 0; }).sort(function(a, b) { return a.date < b.date ? -1 : 1; });
            return (
              <div key={ev.id} className="space-y-2">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div>
                    <KindChip event={ev} short />
                    <h5 className="font-serif text-lg font-bold text-gray-900 mt-1 leading-tight">{ev.title}</h5>
                    <p className="text-sm text-gray-600">{[ev.date ? fmtDate(ev.date) + (daysUntil(ev.date) >= 0 ? " (" + daysUntil(ev.date) + " days)" : "") : "No date yet", ev.location, ev.status].filter(Boolean).join(" · ")}</p>
                  </div>
                  <div className="text-right">
                    <div className="font-serif text-2xl font-bold text-gray-900 leading-none">{pct}%</div>
                    <div className="caps text-gray-500">ready</div>
                  </div>
                </div>
                {(ev.items || []).length > 0 && (
                  <ul className="border-t border-gray-200">
                    {ev.items.map(function(it) {
                      var level = st.readiness[normItem(it)] || READINESS[0];
                      return (
                        <li key={it.id} className="flex items-baseline gap-3 border-b border-gray-200 py-1.5 text-sm">
                          <Dynamic level={level} className="w-8 text-base" />
                          <span className="flex-1 text-gray-800">{itemLabel(it)}</span>
                          <span className="text-xs text-gray-500">{level}</span>
                        </li>
                      );
                    })}
                  </ul>
                )}
                <p className="text-xs text-gray-600">
                  {list.length ? "To-do list: " + done + " of " + list.length + " done" : "No to-do list"}
                  {deadlines.map(function(d) { return " · " + d.label + " " + fmtDate(d.date); }).join("")}
                  {steps.length ? " · Next step: " + steps[0].label + " (" + fmtDate(steps[0].date) + ")" : ""}
                </p>
              </div>
            );
          })}
          {overdue.length > 0 && (
            <div>
              <p className="caps text-red-600 mb-1">Overdue steps</p>
              <ul className="text-sm text-gray-800 list-disc pl-5">{overdue.map(function(m) { return <li key={m.id}>{m.label} <span className="text-gray-500">({fmtDate(m.date)})</span></li>; })}</ul>
            </div>
          )}
          <p className="text-xs text-gray-500">{name} has shared this with you since {fmtDate((st.since || "").slice(0, 10))} and can stop at any time. You see their events, readiness, lists and practice time, not their notes or reflections.</p>
        </div>
      )}
    </div>
  );
}

function hydrateStudent(raw) {
  var s = settingsFromStore(raw.settings) || {};
  var readiness = {};
  (raw.readiness || []).forEach(function(r) { readiness[r.excerpt_key] = r.level; });
  return {
    id: raw.id,
    since: raw.since,
    relation: raw.relation,
    profile: raw.profile || {},
    events: (raw.events || []).map(function(row) {
      var ev = hydrateEvent(eventFromRow(row), (s.eventMeta || {})[row.id], legacyKind());
      // Deadlines travel as plain label/date pairs.
      return ev;
    }),
    readiness: readiness,
    practice: (raw.practice || []).map(practiceFromRow),
    milestones: s.milestonesList || [],
  };
}

function RosterPanel(props) {
  var settings = props.settings;
  var studio = settings.studio || {};
  var [state, setState] = useState({loading: true, students: [], error: ""});
  var [email, setEmail] = useState("");
  var [copied, setCopied] = useState(false);
  var code = props.inviteCode || "";

  var load = useCallback(function() {
    setState(function(s) { return {...s, loading: true, error: ""}; });
    callApi("/api/studio", {action: "roster"}).then(function(r) {
      setState({loading: false, students: (r.students || []).map(hydrateStudent), error: ""});
    }).catch(function(e) {
      setState({loading: false, students: [], error: e.message || "Couldn't load your students."});
    });
  }, []);
  useEffect(function() { load(); }, [load]);

  function patchStudio(fn) {
    props.onPatch(function(s) {
      var cur = {relation: "teacher", name: "", invites: [], plan: {payer: "owner", seats: null}, orgId: null, ...(s.studio || {})};
      return {...s, studio: fn(cur)};
    });
  }

  function invite() {
    var e = email.trim().toLowerCase();
    if (!e || e.indexOf("@") < 0) return;
    patchStudio(function(st) { return {...st, invites: (st.invites || []).filter(function(i) { return i.email !== e; }).concat([{email: e, at: new Date().toISOString()}])}; });
    setEmail("");
  }

  function uninvite(e) {
    patchStudio(function(st) { return {...st, invites: (st.invites || []).filter(function(i) { return i.email !== e; })}; });
  }

  function copyCode() {
    if (navigator.clipboard) navigator.clipboard.writeText(code).then(function() { setCopied(true); setTimeout(function() { setCopied(false); }, 1500); });
  }

  var relation = studio.relation || "teacher";
  var invitesList = studio.invites || [];
  var mailBody = "I'd like to follow your practice on Prova. Open Prova, go to Sharing, and enter my code: " + code;

  return (
    <div className="space-y-5">
      <div className="sheet p-5 sm:p-6 space-y-5">
        <div>
          <h3 className="text-2xl font-bold text-gray-900">{relation === "parent" ? "My musicians" : "My students"}</h3>
          <p className="text-sm text-gray-600 mt-1">Follow a student's upcoming events, what they're preparing and how ready it is. A student appears here once they agree to share with you.</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          {["teacher", "parent"].map(function(r) {
            return (<button key={r} type="button" onClick={function(){patchStudio(function(st){return {...st, relation: r}})}} aria-pressed={relation === r} className={"px-3 py-1 text-sm border " + (relation === r ? "bg-indigo-600 text-white border-gray-900 font-bold" : "border-gray-300 text-gray-700")}>{r === "teacher" ? "I'm a teacher or director" : "I'm a parent or guardian"}</button>);
          })}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="space-y-2">
            <p className="caps text-gray-600">Invite with your code</p>
            <div className="flex items-center gap-3">
              <span className="font-serif text-3xl font-bold tracking-widest text-gray-900 select-all">{code || "······"}</span>
              {code && <Btn variant="secondary" onClick={copyCode}>{copied ? "Copied" : "Copy"}</Btn>}
            </div>
            <p className="text-sm text-gray-600">Give this to a student. They enter it under Sharing and choose to share with you.</p>
          </div>
          <div className="space-y-2">
            <p className="caps text-gray-600">Or invite by email</p>
            <div className="flex gap-2 items-end">
              <div className="flex-1"><Inp value={email} type="email" aria-label="Student's email" onChange={function(e){setEmail(e.target.value)}} onKeyDown={function(e){if (e.key === "Enter") invite()}} placeholder="student@email.com" /></div>
              <Btn variant="secondary" onClick={invite} disabled={email.indexOf("@") < 0}>Invite</Btn>
            </div>
            <p className="text-sm text-gray-600">They'll see your invitation the next time they open Prova. Prova doesn't send the email for you.</p>
          </div>
        </div>
        {invitesList.length > 0 && (
          <ul className="divide-y divide-gray-200 border-y border-gray-300">
            {invitesList.map(function(i) {
              return (
                <li key={i.email} className="flex items-center gap-3 py-2 text-sm">
                  <span className="flex-1 truncate text-gray-800">{i.email}</span>
                  <Tag tone="muted">Invited</Tag>
                  <a className="underline underline-offset-2 text-indigo-600" href={"mailto:" + i.email + "?subject=" + encodeURIComponent("Share your practice with me on Prova") + "&body=" + encodeURIComponent(mailBody)}>Email them</a>
                  <button onClick={function(){uninvite(i.email)}} className="text-gray-500 hover:text-red-600" aria-label={"Remove invitation for " + i.email}>✕</button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {state.loading && <p className="tempo text-gray-500 text-center py-4">Looking for your students…</p>}
      {state.error && (
        <div className="sheet p-4 flex items-center justify-between gap-3 flex-wrap">
          <p className="text-sm text-gray-700">{state.error}</p>
          <Btn variant="secondary" onClick={load}>Try again</Btn>
        </div>
      )}
      {!state.loading && !state.error && state.students.length === 0 && (
        <p className="text-sm text-gray-600 text-center py-4">No one is sharing with you yet.</p>
      )}
      {state.students.map(function(st) { return <StudentCard key={st.id} student={st} />; })}
    </div>
  );
}

export function StudioView(props) {
  var settings = props.settings;
  var supporterFirst = settings.role === "supporter" || !!(settings.studio && !(settings.sharing || []).length);
  var [side, setSide] = useState(supporterFirst ? "follow" : "share");
  return (
    <div className="space-y-5">
      <div className="flex gap-0 border-b-2 border-gray-900">
        {[["share", "Share my progress"], ["follow", "Follow a student"]].map(function(x) {
          return (<button key={x[0]} type="button" onClick={function(){setSide(x[0])}} aria-pressed={side === x[0]} className={"px-4 py-2 caps " + (side === x[0] ? "bg-gray-900 text-white" : "text-gray-600 hover:text-gray-900")}>{x[1]}</button>);
        })}
      </div>
      {side === "share"
        ? <SharingPanel settings={settings} userId={props.userId} onPatch={props.onPatch} />
        : <RosterPanel settings={settings} inviteCode={props.inviteCode} onPatch={props.onPatch} />}
    </div>
  );
}
