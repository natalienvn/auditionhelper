// Site-wide switches.

// Sign-up is closed to under-18s until parental consent and privacy handling
// for minors are in place. Leave this off until then. To open it, set
// VITE_ALLOW_UNDER_18_SIGNUP=true in the site's environment and redeploy.
export var ALLOW_UNDER_18_SIGNUP = import.meta.env.VITE_ALLOW_UNDER_18_SIGNUP === "true";
