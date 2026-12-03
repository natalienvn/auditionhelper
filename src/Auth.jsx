import { useState } from "react";
import { supabase } from "./supabaseClient";
import { ProvaMark } from "./Brand";
import { Btn, Inp } from "./ui";
import { ALLOW_UNDER_18_SIGNUP } from "./config";

export default function Auth() {
  var [email, setEmail] = useState("");
  var [password, setPassword] = useState("");
  var [isSignUp, setIsSignUp] = useState(false);
  var [adult, setAdult] = useState(false);
  var [loading, setLoading] = useState(false);
  var [error, setError] = useState("");
  var [message, setMessage] = useState("");

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setMessage("");

    if (isSignUp) {
      // Accounts are for adults until consent and privacy handling for
      // under-18s are in place (see src/config.js).
      if (!ALLOW_UNDER_18_SIGNUP && !adult) {
        setError("Prova accounts are for people 18 and over for now.");
        return;
      }
      setLoading(true);
      var { error: signUpError } = await supabase.auth.signUp({ email, password, options: { data: { confirmed_adult: adult, confirmed_adult_at: new Date().toISOString() } } });
      if (signUpError) setError(signUpError.message);
      else setMessage("Check your email for a confirmation link.");
    } else {
      setLoading(true);
      var { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
      if (signInError) setError(signInError.message);
    }
    setLoading(false);
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-4">
      <div className="max-w-sm w-full space-y-7">
        <div className="text-center space-y-3">
          <ProvaMark size={56} className="mx-auto" />
          <h1 className="text-6xl font-bold text-gray-900 leading-none">Prova</h1>
          <div className="staff max-w-40 mx-auto" />
          <p className="tempo text-lg text-gray-600">Prepare for every performance, one run-through at a time.</p>
        </div>
        <div className="sheet p-6 sm:p-8 space-y-5">
          <p className="caps text-gray-600 text-center">{isSignUp ? "Create your account" : "Sign in to continue"}</p>

          <form onSubmit={handleSubmit} className="space-y-4">
            <Inp label="Email" type="email" value={email} onChange={function(e) { setEmail(e.target.value); }} placeholder="you@email.com" required autoComplete="email" />
            <Inp label="Password" type="password" value={password} onChange={function(e) { setPassword(e.target.value); }} placeholder="••••••••" required minLength={6} autoComplete={isSignUp ? "new-password" : "current-password"} />

            {isSignUp && !ALLOW_UNDER_18_SIGNUP && (
              <div className="space-y-2">
                <label className="flex items-start gap-2 text-sm text-gray-800">
                  <input type="checkbox" className="mt-1" checked={adult} onChange={function(e) { setAdult(e.target.checked); }} />
                  <span>I am 18 or older.</span>
                </label>
                <p className="text-xs text-gray-500">Prova isn't open to under-18s yet. If you're a student, ask your teacher or a parent about it.</p>
              </div>
            )}

            {error && <p className="text-sm text-red-700 border border-red-600 bg-red-50 px-3 py-2">{error}</p>}
            {message && <p className="text-sm text-emerald-800 border border-emerald-700 bg-emerald-50 px-3 py-2">{message}</p>}

            <Btn type="submit" disabled={loading || (isSignUp && !ALLOW_UNDER_18_SIGNUP && !adult)} className="w-full">
              {loading ? "…" : isSignUp ? "Sign up" : "Sign in"}
            </Btn>
          </form>

          <p className="text-center text-sm text-gray-600">
            {isSignUp ? "Already have an account?" : "Don't have an account?"}{" "}
            <button onClick={function() { setIsSignUp(!isSignUp); setError(""); setMessage(""); }} className="text-indigo-600 font-bold underline underline-offset-2">
              {isSignUp ? "Sign in" : "Sign up"}
            </button>
          </p>
        </div>
      </div>
    </div>
  );
}
