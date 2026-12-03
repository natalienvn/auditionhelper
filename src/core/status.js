// Statuses carry a phase the core understands, whatever a template calls them:
//   active — still preparing      done — it happened
//   success — it happened and went the way they hoped      withdrawn — called off
// Templates build their status lists with st("Made it!", "success").
export var TONE_OF_PHASE = { active: "active", done: "done", success: "positive", withdrawn: "muted" };

export function st(value, phase, tone) {
  return { value: value, phase: phase, tone: tone || TONE_OF_PHASE[phase] };
}
