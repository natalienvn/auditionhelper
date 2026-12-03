// Shared pieces of Prova's interface: the "engraver's edition" look.
/* eslint-disable react-refresh/only-export-components */
import { useId } from "react";
import { READINESS, kindLabel, kindShort, templateOf, statusTone, readinessWord } from "./core/templates";
import { getShortName } from "./core/model";

// ── Glyphs: notation marks drawn as line art ─────────────
var GLYPHS = {
  fermata: <><path d="M4 16 A8 8 0 0 1 20 16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /><circle cx="12" cy="14.5" r="2" fill="currentColor" /></>,
  accent: <path d="M4 7 L20 12 L4 17" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />,
  repeat: <><rect x="4" y="4" width="3" height="16" fill="currentColor" /><rect x="9.5" y="4" width="1.2" height="16" fill="currentColor" /><circle cx="15" cy="9.5" r="1.7" fill="currentColor" /><circle cx="15" cy="14.5" r="1.7" fill="currentColor" /></>,
  doublebar: <><rect x="8" y="3" width="1.3" height="18" fill="currentColor" /><rect x="12" y="3" width="4" height="18" fill="currentColor" /></>,
  sharp: <><path d="M9 3 V21 M15 3 V21" stroke="currentColor" strokeWidth="1.6" /><path d="M5 9.5 L19 6.5 M5 17.5 L19 14.5" stroke="currentColor" strokeWidth="3" /></>,
  segno: <><path d="M16 7 C16 3 8 3 8 8 C8 12 16 12 16 16 C16 21 8 21 8 17" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /><path d="M5 20 L19 4" stroke="currentColor" strokeWidth="1.6" /><circle cx="6" cy="11" r="1.3" fill="currentColor" /><circle cx="18" cy="13" r="1.3" fill="currentColor" /></>,
  coda: <><ellipse cx="12" cy="12" rx="5" ry="7" fill="none" stroke="currentColor" strokeWidth="2.2" /><path d="M12 2 V22 M3 12 H21" stroke="currentColor" strokeWidth="1.4" /></>,
  hairpin: <path d="M20 6 L4 12 L20 18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />,
  natural: <><path d="M9 3 V17 M15 7 V21" stroke="currentColor" strokeWidth="1.6" /><path d="M9 9.5 L15 7.5 M9 16.5 L15 14.5" stroke="currentColor" strokeWidth="3" /></>,
  tie: <path d="M3 9 C8 17 16 17 21 9" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />,
  plus: <path d="M12 5 V19 M5 12 H19" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />,
  menu: <path d="M4 7 H20 M4 12 H20 M4 17 H20" stroke="currentColor" strokeWidth="1.6" />,
};

export function Glyph(props) {
  var size = props.size || 18;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className={"shrink-0 " + (props.className || "")} style={props.style}>
      {GLYPHS[props.name] || GLYPHS.fermata}
    </svg>
  );
}

// ── Buttons and fields ───────────────────────────────────
export function Btn(props) {
  var variant = props.variant || "primary";
  var rest = Object.assign({}, props);
  delete rest.children; delete rest.variant; delete rest.className;
  return (
    <button className={"key key-" + variant + " " + (props.className || "")} {...rest}>
      {props.children}
    </button>
  );
}

export function Inp(props) {
  var rest = Object.assign({}, props);
  delete rest.label; delete rest.hint;
  var autoId = useId();
  var id = props.id || autoId;
  return (
    <div className="flex flex-col gap-1 min-w-0">
      {props.label && <label htmlFor={id} className="caps text-gray-600">{props.label}</label>}
      <input className="field" {...rest} id={id} />
      {props.hint && <span className="text-xs text-gray-500">{props.hint}</span>}
    </div>
  );
}

export function Sel(props) {
  var rest = Object.assign({}, props);
  delete rest.label; delete rest.options;
  var autoId = useId();
  var id = props.id || autoId;
  return (
    <div className="flex flex-col gap-1 min-w-0">
      {props.label && <label htmlFor={id} className="caps text-gray-600">{props.label}</label>}
      <select className="field" {...rest} id={id}>
        {props.options.map(function(o) {
          var value = typeof o === "string" ? o : o.value;
          var label = typeof o === "string" ? o : o.label;
          return <option key={value} value={value}>{label}</option>;
        })}
      </select>
    </div>
  );
}

// ── Tags ─────────────────────────────────────────────────
export function Tag(props) {
  return <span className={"tag tag-" + (props.tone || "done") + " " + (props.className || "")} style={props.style}>{props.children}</span>;
}

// An event's status
export function Badge(props) {
  var ev = props.event;
  return <Tag tone={statusTone(ev)}>{ev.status}</Tag>;
}

// The kind of event, in its template's cover colour
export function KindChip(props) {
  var ev = props.event;
  var tpl = templateOf(ev);
  return (
    <span className={"tag " + (props.className || "")} style={{color: tpl.color}}>
      <Glyph name={tpl.glyph} size={11} />{props.short ? kindShort(ev) : kindLabel(ev)}
    </span>
  );
}

// A small tag naming an event (on milestones, planner rows...)
export function EventTag(props) {
  var ev = props.event;
  var on = props.selected === undefined ? true : props.selected;
  var style = on ? {color: templateOf(ev).color} : null;
  var content = (<>{getShortName(ev)}{props.suffix || ""}</>);
  if (props.onClick) {
    return (<button type="button" onClick={props.onClick} className={"tag " + (on ? "" : "tag-muted")} style={style}>{content}</button>);
  }
  return (<span className={"tag " + (on ? "" : "tag-muted")} style={style}>{content}</span>);
}

// Readiness is written as a dynamic marking: the louder, the readier.
export var DYNAMICS = ["ppp", "pp", "mp", "f", "ff"];
var READY_TONES = ["text-gray-400", "text-red-600", "text-amber-600", "text-gray-800", "text-emerald-700"];

export function readinessIndex(level) {
  var i = READINESS.indexOf(level);
  return i < 0 ? 0 : i;
}

export function Dynamic(props) {
  var i = readinessIndex(props.level);
  return <span className={"dyn " + READY_TONES[i] + " " + (props.className || "")} title={props.level}>{DYNAMICS[i]}</span>;
}

export function RBadge(props) {
  var i = readinessIndex(props.level);
  return (
    <span className={"inline-flex items-baseline gap-1.5 whitespace-nowrap " + READY_TONES[i]}>
      <span className="dyn text-base">{DYNAMICS[i]}</span>
      <span className="text-xs text-gray-600">{readinessWord(props.level, props.template)}</span>
    </span>
  );
}

// Days to go, as a ring that fills over the last 60 days.
export function MultiRest(props) {
  var d = props.days;
  var label = d === 0 ? "today" : d === 1 ? "day to go" : "days to go";
  if (d < 0 || d === Infinity || d === undefined) return null;
  var size = props.big ? 132 : 76;
  var sw = props.big ? 9 : 6;
  var r = (size - sw) / 2;
  var c = 2 * Math.PI * r;
  var frac = Math.max(0.04, Math.min(1, 1 - d / 60));
  return (
    <div className={"relative inline-flex items-center justify-center shrink-0 " + (props.className || "")} style={{width: size, height: size}} title={d + " " + label}>
      <svg width={size} height={size} viewBox={"0 0 " + size + " " + size} aria-hidden="true" className="absolute inset-0 -rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-indigo-100)" strokeWidth={sw} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--accent)" strokeWidth={sw} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - frac)} />
      </svg>
      <div className="text-center leading-none">
        <div className="font-bold tracking-tight text-gray-900" style={{fontSize: props.big ? 40 : 22}}>{d}</div>
        <div className="text-gray-500 font-medium mt-1" style={{fontSize: props.big ? 12 : 9}}>{label}</div>
      </div>
    </div>
  );
}

// Section title
export function SectionHead(props) {
  return (
    <div className={props.className || ""}>
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          {props.kicker && <div className="text-sm font-semibold text-indigo-600 mb-1">{props.kicker}</div>}
          <h2 className="text-2xl sm:text-3xl font-bold text-gray-900">{props.title}</h2>
        </div>
        {props.right}
      </div>
    </div>
  );
}

export function Modal(props) {
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4" style={{background: "rgb(28 27 34 / 0.35)", backdropFilter: "blur(6px)"}} onClick={props.onClose}>
      <div className={"sheet w-full max-h-[92vh] overflow-y-auto rounded-b-none sm:rounded-b-[20px] shadow-2xl " + (props.wide ? "sm:max-w-3xl" : "sm:max-w-lg")} onClick={function(e){e.stopPropagation()}} role="dialog" aria-modal="true" aria-label={props.title}>
        <div className="flex items-start justify-between gap-3 px-5 pt-5">
          <h3 className="text-xl font-bold text-gray-900 leading-tight">{props.title}</h3>
          <button onClick={props.onClose} className="text-gray-500 hover:text-gray-900 text-lg leading-none p-1" aria-label="Close">✕</button>
        </div>
        <div className="p-5 space-y-4">{props.children}</div>
      </div>
    </div>
  );
}

// ── Profile pictures ─────────────────────────────────────
export var INSTRUMENTS = ["Violin","Viola","Cello","Double Bass","Flute","Oboe","Clarinet","Bassoon","Saxophone","French Horn","Trumpet","Trombone","Bass Trombone","Euphonium","Tuba","Percussion","Timpani","Harp","Guitar","Piano","Organ","Voice","Composition","Conducting","Other"];



export var COMPOSER_AVATARS = [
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

export function ComposerAvatarSVG(props) {
  var c = props.composer;
  var size = props.size || 64;
  if (!c) return (<svg width={size} height={size} viewBox="0 0 100 100"><circle cx="50" cy="50" r="45" fill="#f5e4e3" /><text x="50" y="58" textAnchor="middle" fontSize="30">♪</text></svg>);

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

export function isPhoto(value) {
  return typeof value === "string" && (value.indexOf("data:image/") === 0 || value.indexOf("https://") === 0);
}

// A person's picture: their own photo, a composer avatar, or their initial.
// `value` is what is stored for them: a photo URL / data URL or a composer id.
export function Avatar(props) {
  var size = props.size || 40;
  var value = props.value;
  var frame = "rounded-full overflow-hidden shrink-0 bg-indigo-100 flex items-center justify-center " + (props.className || "");
  var style = {width: size, height: size, boxShadow: "0 0 0 2px #fff, 0 0 0 3px var(--color-gray-200)"};
  if (isPhoto(value)) {
    return (<span className={frame} style={style}><img src={value} alt={props.name ? props.name + "'s photo" : "Profile photo"} width={size} height={size} className="w-full h-full object-cover" /></span>);
  }
  var comp = value && COMPOSER_AVATARS.find(function(c) { return c.id === value; });
  if (comp) return (<span className={frame} style={style}><ComposerAvatarSVG composer={comp} size={size} /></span>);
  return (<span className={frame} style={style}><span className="font-bold text-indigo-700" style={{fontSize: size * 0.42}}>{props.name ? props.name.trim()[0].toUpperCase() : "♪"}</span></span>);
}
