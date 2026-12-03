// Performance types.
//
// Every performance in Prova has a type. The type decides the vocabulary the
// app uses (orchestra vs. school vs. venue, "excerpt" vs. "piece"), the rounds
// and outcomes on offer, the extra details worth tracking, a starter prep
// checklist, suggested milestones, extra reflection prompts, and what the
// coach focuses on. Anything a person labels themselves uses the "other" type
// with their own label.
//
// Storage note: the Supabase `auditions` table only has the original columns,
// and its `status` column only ever held Preparing / Auditioned / Won /
// Withdrew. Each type-specific outcome therefore carries a `base` status that
// is written to that column, and the richer per-performance data (type, label,
// outcome, details, checklist) lives in user_settings.performanceMeta.

export var BASE_STATUSES = ["Preparing", "Auditioned", "Won", "Withdrew"];

// tone → badge classes
export var TONE_CLASSES = {
  active: "bg-brass-100 text-brass-700 ring-1 ring-inset ring-brass-300/60",
  progress: "bg-purple-50 text-purple-700 ring-1 ring-inset ring-purple-200",
  done: "bg-indigo-50 text-indigo-700 ring-1 ring-inset ring-indigo-200",
  positive: "bg-emerald-50 text-emerald-800 ring-1 ring-inset ring-emerald-200",
  muted: "bg-gray-100 text-gray-500 ring-1 ring-inset ring-gray-200",
};

function st(value, tone, base, active) {
  return { value: value, tone: tone, base: base, active: !!active };
}

export var PERFORMANCE_TYPES = {
  orchestral: {
    id: "orchestral",
    label: "Orchestral audition",
    short: "Orchestral",
    noun: "audition",
    icon: "🎻",
    chip: "bg-indigo-50 text-indigo-700 ring-1 ring-inset ring-indigo-200",
    chipOn: "bg-indigo-600 text-white ring-1 ring-inset ring-indigo-600",
    hostLabel: "Orchestra",
    hostPlaceholder: "Chicago Symphony Orchestra",
    shortPlaceholder: "CSO",
    locationPlaceholder: "Symphony Center",
    repLabel: "Excerpt list",
    repNoun: "excerpt",
    piecePlaceholder: "Brahms Symphony No. 1",
    movementPlaceholder: "IV",
    freePlaceholder: "e.g. Don Juan opening",
    showMeasures: true,
    roundLabel: "Round",
    rounds: ["Recorded round", "Preliminary", "Semi-final", "Final", "Trial week"],
    statuses: [
      st("Preparing", "active", "Preparing", true),
      st("Advanced", "progress", "Preparing", true),
      st("Auditioned", "done", "Auditioned"),
      st("Won", "positive", "Won"),
      st("Didn't advance", "muted", "Auditioned"),
      st("Withdrew", "muted", "Withdrew"),
    ],
    details: [
      { key: "resumeDue", label: "Résumé / application due", type: "date" },
      { key: "recordingDue", label: "Recorded round due", type: "date" },
      { key: "deposit", label: "Deposit / fee", type: "text", placeholder: "$50 refundable" },
      { key: "screen", label: "Screen", type: "text", placeholder: "Screen through the final round" },
    ],
    checklist: [
      "Send résumé / application",
      "Get the official excerpt list",
      "Collect the parts and check editions",
      "Listen to recordings of every excerpt",
      "Book travel and lodging",
      "Mock audition behind a screen",
      "Plan the warm-up for the day",
    ],
    milestones: [
      { daysOut: 21, label: "Play excerpts for a friend or colleague" },
      { daysOut: 14, label: "Full run-through for someone" },
      { daysOut: 7, label: "Mock audition (simulate real conditions)" },
      { daysOut: 3, label: "Final dress run-through" },
    ],
    reflections: [
      { key: "panelFeedback", label: "Committee feedback", icon: "🗒️", placeholder: "Anything the committee or personnel manager told you..." },
    ],
    coachFocus: "an orchestral audition: excerpt consistency, tempo and style choices, playing for a screened committee, handling rounds, and audition-day logistics",
    dayWord: "audition",
  },

  school: {
    id: "school",
    label: "School / college audition",
    short: "School",
    noun: "audition",
    icon: "🎓",
    chip: "bg-purple-50 text-purple-700 ring-1 ring-inset ring-purple-200",
    chipOn: "bg-purple-600 text-white ring-1 ring-inset ring-purple-600",
    hostLabel: "School / program",
    hostPlaceholder: "Eastman School of Music",
    shortPlaceholder: "Eastman",
    locationPlaceholder: "Rochester, NY",
    repLabel: "Audition repertoire",
    repNoun: "piece",
    piecePlaceholder: "Bach Cello Suite No. 3",
    movementPlaceholder: "Prelude",
    freePlaceholder: "e.g. Chopin Ballade No. 1",
    showMeasures: false,
    roundLabel: "Round",
    rounds: ["Pre-screening", "Live audition", "Recorded audition", "Callback", "Interview"],
    statuses: [
      st("Preparing", "active", "Preparing", true),
      st("Applied", "progress", "Preparing", true),
      st("Passed pre-screen", "progress", "Preparing", true),
      st("Auditioned", "done", "Auditioned"),
      st("Accepted", "positive", "Won"),
      st("Waitlisted", "done", "Auditioned"),
      st("Not admitted", "muted", "Auditioned"),
      st("Withdrew", "muted", "Withdrew"),
    ],
    details: [
      { key: "degree", label: "Degree / program", type: "text", placeholder: "MM Performance" },
      { key: "studio", label: "Teacher / studio", type: "text", placeholder: "Prof. Rivera's studio" },
      { key: "applicationDue", label: "Application due", type: "date" },
      { key: "prescreenDue", label: "Pre-screening due", type: "date" },
      { key: "otherRequirements", label: "Other requirements", type: "text", placeholder: "Theory placement, interview, sight-reading" },
    ],
    checklist: [
      "Submit the application",
      "Record the pre-screening video",
      "Ask for recommendation letters",
      "Send transcripts",
      "Prepare for theory and aural tests",
      "Prepare interview answers",
      "Contact the teacher / request a lesson",
      "Book travel for the live audition",
      "Arrange a collaborative pianist if needed",
    ],
    milestones: [
      { daysOut: 45, label: "Pre-screening recording finished" },
      { daysOut: 30, label: "Full program run-through" },
      { daysOut: 21, label: "Play the full program for a colleague" },
      { daysOut: 14, label: "Mock audition with interview questions" },
      { daysOut: 7, label: "Final run-through of the full program" },
      { daysOut: 3, label: "Review materials and travel plans" },
    ],
    reflections: [
      { key: "interview", label: "Interview and questions", icon: "💬", placeholder: "What did they ask? How did you answer?" },
      { key: "facultyFeedback", label: "Faculty feedback / lesson", icon: "🧑‍🏫", placeholder: "Comments from the panel or the teacher you met..." },
      { key: "schoolFit", label: "How the school felt", icon: "🏛️", placeholder: "Students, facilities, the vibe — would you go?" },
    ],
    coachFocus: "a school or college audition: pre-screening recordings, balancing contrasting repertoire, interviews and talking about yourself, theory and aural tests, and showing potential to a faculty panel",
    dayWord: "audition",
  },

  jury: {
    id: "jury",
    label: "Jury",
    short: "Jury",
    noun: "jury",
    icon: "📋",
    chip: "bg-sky-50 text-sky-800 ring-1 ring-inset ring-sky-200",
    chipOn: "bg-sky-700 text-white ring-1 ring-inset ring-sky-700",
    hostLabel: "School / course",
    hostPlaceholder: "Applied Cello, Spring semester",
    shortPlaceholder: "Spring jury",
    locationPlaceholder: "Recital Hall B",
    repLabel: "Jury repertoire",
    repNoun: "piece",
    piecePlaceholder: "Saint-Saëns Concerto No. 1",
    movementPlaceholder: "I",
    freePlaceholder: "e.g. Scales: all major, 3 octaves",
    showMeasures: false,
    roundLabel: "Jury type",
    rounds: ["End-of-semester jury", "Mid-term jury", "Barrier / proficiency", "Degree hearing", "Placement"],
    statuses: [
      st("Preparing", "active", "Preparing", true),
      st("Postponed", "progress", "Preparing", true),
      st("Performed", "done", "Auditioned"),
      st("Passed", "positive", "Won"),
      st("Re-jury needed", "progress", "Preparing", true),
    ],
    details: [
      { key: "requirements", label: "Requirements", type: "text", placeholder: "Scales, études, sight-reading, 15 minutes" },
      { key: "repSheetDue", label: "Rep sheet due", type: "date" },
      { key: "pianist", label: "Collaborative pianist", type: "text", placeholder: "Name" },
      { key: "timeSlot", label: "Time slot", type: "text", placeholder: "Dec 12, 2:40 pm" },
    ],
    checklist: [
      "Confirm requirements with your teacher",
      "Turn in the rep sheet",
      "Book rehearsals with your pianist",
      "Scales and technical requirements",
      "Sight-reading practice",
      "Sign up for a jury time",
    ],
    milestones: [
      { daysOut: 28, label: "Play the full jury program for your teacher" },
      { daysOut: 21, label: "First rehearsal with your pianist" },
      { daysOut: 14, label: "Mock jury for studio-mates" },
      { daysOut: 7, label: "Dress run with your pianist" },
      { daysOut: 2, label: "Light run-through, then rest" },
    ],
    reflections: [
      { key: "juryComments", label: "Jury comments and grade", icon: "🧾", placeholder: "Written comments, scores, what the faculty said..." },
      { key: "nextSemester", label: "Goals for next semester", icon: "🎯", placeholder: "What to work on before the next jury..." },
    ],
    coachFocus: "a school jury: meeting the requirements (scales, études, sight-reading), working with a collaborative pianist, making a short program sound polished for faculty, and using jury comments to set goals",
    dayWord: "jury",
  },

  competition: {
    id: "competition",
    label: "Competition",
    short: "Competition",
    noun: "competition",
    icon: "🏆",
    chip: "bg-brass-100 text-brass-700 ring-1 ring-inset ring-brass-300/60",
    chipOn: "bg-brass-700 text-white ring-1 ring-inset ring-brass-700",
    hostLabel: "Competition",
    hostPlaceholder: "Fischoff National Chamber Music Competition",
    shortPlaceholder: "Fischoff",
    locationPlaceholder: "South Bend, IN",
    repLabel: "Competition repertoire",
    repNoun: "piece",
    piecePlaceholder: "Prokofiev Sonata No. 2",
    movementPlaceholder: "I",
    freePlaceholder: "e.g. Commissioned piece",
    showMeasures: false,
    roundLabel: "Round",
    rounds: ["Recording round", "Preliminary", "Quarter-final", "Semi-final", "Final"],
    statuses: [
      st("Preparing", "active", "Preparing", true),
      st("Applied", "progress", "Preparing", true),
      st("Advanced", "progress", "Preparing", true),
      st("Competed", "done", "Auditioned"),
      st("Prizewinner", "positive", "Won"),
      st("Didn't advance", "muted", "Auditioned"),
      st("Withdrew", "muted", "Withdrew"),
    ],
    details: [
      { key: "category", label: "Category / age division", type: "text", placeholder: "Senior strings, 18–30" },
      { key: "applicationDue", label: "Application due", type: "date" },
      { key: "recordingDue", label: "Recording due", type: "date" },
      { key: "timeLimit", label: "Time limits", type: "text", placeholder: "Prelim 20 min, final 40 min" },
      { key: "pianist", label: "Collaborator", type: "text", placeholder: "Name" },
      { key: "prizes", label: "Prizes", type: "text", placeholder: "1st: $10,000 + recital" },
    ],
    checklist: [
      "Check eligibility and the rules",
      "Submit the application and fee",
      "Record and submit the recording round",
      "Time each round's program",
      "Rehearse with your collaborator",
      "Memory check",
      "Plan concert attire",
      "Book travel and lodging",
    ],
    milestones: [
      { daysOut: 42, label: "Repertoire memorized" },
      { daysOut: 28, label: "Record a full run and listen back" },
      { daysOut: 21, label: "Perform the program for an audience" },
      { daysOut: 14, label: "Mock round with the time limit" },
      { daysOut: 7, label: "Dress run with your collaborator" },
      { daysOut: 3, label: "Final run in concert attire" },
    ],
    reflections: [
      { key: "judgesFeedback", label: "Judges' feedback and results", icon: "⚖️", placeholder: "Scores, comments, who advanced and why..." },
      { key: "otherCompetitors", label: "What I learned from other competitors", icon: "👂", placeholder: "Interpretations, stage presence, programming ideas..." },
    ],
    coachFocus: "a music competition: programming within time limits, memory security, interpretive choices that stand out to a jury, pacing energy across rounds, and resilience between rounds",
    dayWord: "competition",
  },

  recital: {
    id: "recital",
    label: "Recital",
    short: "Recital",
    noun: "recital",
    icon: "🎼",
    chip: "bg-emerald-50 text-emerald-800 ring-1 ring-inset ring-emerald-200",
    chipOn: "bg-emerald-700 text-white ring-1 ring-inset ring-emerald-700",
    hostLabel: "Recital",
    hostPlaceholder: "Senior Degree Recital",
    shortPlaceholder: "Senior recital",
    locationPlaceholder: "Kilbourn Hall",
    repLabel: "Program",
    repNoun: "piece",
    piecePlaceholder: "Schumann Fantasiestücke, Op. 73",
    movementPlaceholder: "",
    freePlaceholder: "e.g. Encore: Fauré Après un rêve",
    showMeasures: false,
    roundLabel: "Recital type",
    rounds: ["Degree recital", "Junior recital", "Senior recital", "Graduate recital", "Lecture recital", "Studio recital", "Concert / guest recital"],
    statuses: [
      st("Preparing", "active", "Preparing", true),
      st("Hearing passed", "progress", "Preparing", true),
      st("Postponed", "progress", "Preparing", true),
      st("Performed", "positive", "Won"),
      st("Cancelled", "muted", "Withdrew"),
    ],
    details: [
      { key: "hearingDate", label: "Recital hearing", type: "date" },
      { key: "programNotesDue", label: "Program notes due", type: "date" },
      { key: "programLength", label: "Program length", type: "text", placeholder: "60 minutes with intermission" },
      { key: "collaborators", label: "Collaborators", type: "text", placeholder: "Pianist, guest artists" },
    ],
    checklist: [
      "Book the hall and date",
      "Get the program approved",
      "Confirm collaborators and rehearsal times",
      "Pass the recital hearing",
      "Write program notes",
      "Design and print programs",
      "Arrange a recording",
      "Invite people and publicize",
      "Plan stage setup and page turner",
    ],
    milestones: [
      { daysOut: 60, label: "Whole program learned" },
      { daysOut: 42, label: "First full run-through" },
      { daysOut: 28, label: "Ready for the recital hearing" },
      { daysOut: 21, label: "Program notes finished" },
      { daysOut: 14, label: "Run the program for friends" },
      { daysOut: 7, label: "Dress rehearsal in the hall" },
      { daysOut: 2, label: "Light run-through, then rest" },
    ],
    reflections: [
      { key: "programFlow", label: "Program flow and stamina", icon: "🌊", placeholder: "Pacing, order of pieces, where energy dipped..." },
      { key: "audience", label: "Audience and atmosphere", icon: "👏", placeholder: "How the room felt, comments afterward..." },
      { key: "recordingNotes", label: "Listening back to the recording", icon: "🎧", placeholder: "What you hear now that you didn't on stage..." },
    ],
    coachFocus: "a recital: building stamina for a full program, pacing and program order, collaborating with other musicians, stage presence and speaking to the audience, program notes, and the logistics of hall, hearing and publicity",
    dayWord: "recital",
  },

  other: {
    id: "other",
    label: "Other performance",
    short: "Other",
    noun: "performance",
    icon: "✨",
    chip: "bg-gray-100 text-gray-700 ring-1 ring-inset ring-gray-200",
    chipOn: "bg-gray-800 text-white ring-1 ring-inset ring-gray-800",
    hostLabel: "Event / host",
    hostPlaceholder: "Summer festival chamber concert",
    shortPlaceholder: "Festival",
    locationPlaceholder: "Venue",
    repLabel: "Repertoire",
    repNoun: "piece",
    piecePlaceholder: "Piece",
    movementPlaceholder: "",
    freePlaceholder: "e.g. Set list item",
    showMeasures: false,
    roundLabel: "Part / round",
    rounds: [],
    statuses: [
      st("Preparing", "active", "Preparing", true),
      st("Postponed", "progress", "Preparing", true),
      st("Performed", "positive", "Won"),
      st("Cancelled", "muted", "Withdrew"),
    ],
    details: [
      { key: "collaborators", label: "Collaborators", type: "text", placeholder: "Who you're performing with" },
      { key: "callTime", label: "Call time / schedule", type: "text", placeholder: "Call 6:30, downbeat 7:30" },
    ],
    checklist: [
      "Confirm date, time and venue",
      "Finalize what you're playing",
      "Rehearse with collaborators",
      "Plan what to wear",
    ],
    milestones: [
      { daysOut: 14, label: "Full run-through for someone" },
      { daysOut: 7, label: "Dress rehearsal" },
      { daysOut: 2, label: "Light run-through, then rest" },
    ],
    reflections: [],
    coachFocus: "a performance the musician described in their own words",
    dayWord: "performance",
  },
};

export var TYPE_ORDER = ["orchestral", "school", "jury", "competition", "recital", "other"];

// Legacy records: everything used to be orchestral, and the old DMA helper is
// now a school / college audition.
export function normalizeTypeId(t) {
  if (t === "dma") return "school";
  return PERFORMANCE_TYPES[t] ? t : "orchestral";
}

export function getType(p) {
  return PERFORMANCE_TYPES[normalizeTypeId(p && p.type)];
}

// The name shown for a performance's type, using the person's own label for "other".
export function typeLabel(p) {
  var t = getType(p);
  if (t.id === "other" && p && p.customLabel && p.customLabel.trim()) return p.customLabel.trim();
  return t.label;
}

export function typeShort(p) {
  var t = getType(p);
  if (t.id === "other" && p && p.customLabel && p.customLabel.trim()) return p.customLabel.trim();
  return t.short;
}

// The word used for one of these in a sentence: "audition", "jury", "recital"...
export function typeNoun(p) {
  var t = getType(p);
  if (t.id === "other" && p && p.customLabel && p.customLabel.trim()) return p.customLabel.trim().toLowerCase();
  return t.noun;
}

export function statusOptions(p) {
  var t = getType(p);
  var opts = t.statuses.map(function(s) { return s.value; });
  if (p && p.status && opts.indexOf(p.status) < 0) opts.push(p.status);
  return opts;
}

export function statusInfo(p) {
  var t = getType(p);
  var status = (p && p.status) || "Preparing";
  var found = t.statuses.find(function(s) { return s.value === status; });
  if (found) return found;
  // Fall back to the original four statuses.
  if (status === "Won") return st(status, "positive", "Won");
  if (status === "Withdrew") return st(status, "muted", "Withdrew");
  if (status === "Preparing") return st(status, "active", "Preparing", true);
  return st(status, "done", "Auditioned");
}

export function isActive(p) {
  return statusInfo(p).active;
}

export function isFinished(p) {
  return !isActive(p);
}

export function baseStatus(p) {
  return statusInfo(p).base;
}

export function statusClasses(p) {
  return TONE_CLASSES[statusInfo(p).tone] || TONE_CLASSES.muted;
}

export function defaultChecklist(typeId) {
  var t = PERFORMANCE_TYPES[normalizeTypeId(typeId)];
  return t.checklist.map(function(label, i) {
    return { id: "c" + i + Math.random().toString(36).slice(2, 6), label: label, done: false };
  });
}

// Milestone templates (days before the date) per type, with the person's own
// edits from Settings taking priority.
export function milestoneTemplate(typeId, settings) {
  var id = normalizeTypeId(typeId);
  var custom = settings && settings.milestoneTemplates && settings.milestoneTemplates[id];
  if (custom && custom.length) return custom;
  if (id === "orchestral" && settings && settings.runThroughMilestones && settings.runThroughMilestones.length) {
    return settings.runThroughMilestones;
  }
  return PERFORMANCE_TYPES[id].milestones;
}

// Dated deadlines from a performance's details (application due, hearing...).
export function detailDeadlines(p) {
  var t = getType(p);
  var d = (p && p.details) || {};
  return t.details
    .filter(function(f) { return f.type === "date" && d[f.key]; })
    .map(function(f) { return { key: f.key, label: f.label, date: d[f.key] }; });
}

export var BASE_REFLECTION_FIELDS = [
  { key: "wentWell", label: "What went well", icon: "✅", placeholder: "What did you nail? What felt strong?" },
  { key: "didntGoWell", label: "What didn't go well", icon: "🔻", placeholder: "What fell apart or felt shaky?" },
  { key: "onStage", label: "How I felt on stage", icon: "🎭", placeholder: "Nerves? Confidence? Focus? Energy level?" },
  { key: "thatMorning", label: "What I did that day", icon: "🌅", placeholder: "Warm-up routine, food, travel, timing..." },
  { key: "sleepNightBefore", label: "How I slept the night before", icon: "🌙", placeholder: "Hours, quality, anything that helped or hurt..." },
  { key: "dayBefore", label: "What I did the day before", icon: "📅", placeholder: "Practice, rest, travel, social, mental prep..." },
];
var GENERAL_NOTES = { key: "generalNotes", label: "General notes", icon: "📝", placeholder: "Anything else worth remembering for next time..." };

export function reflectionFields(p) {
  return BASE_REFLECTION_FIELDS.concat(getType(p).reflections || []).concat([GENERAL_NOTES]);
}
