import { useState } from "react";
import { supabase } from "./supabaseClient";
import { ProvaMark } from "./Brand";

export default function Auth() {
  var [email, setEmail] = useState("");
  var [password, setPassword] = useState("");
  var [isSignUp, setIsSignUp] = useState(false);
  var [loading, setLoading] = useState(false);
  var [error, setError] = useState("");
  var [message, setMessage] = useState("");

  async function handleSubmit(e) {
    e.preventDefault();
    setLoading(true);
    setError("");
    setMessage("");

    if (isSignUp) {
      var { error: signUpError } = await supabase.auth.signUp({ email, password });
      if (signUpError) {
        setError(signUpError.message);
      } else {
        setMessage("Check your email for a confirmation link!");
      }
    } else {
      var { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
      if (signInError) {
        setError(signInError.message);
      }
    }
    setLoading(false);
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-4">
      <div className="max-w-sm w-full space-y-8">
        <div className="text-center space-y-3">
          <ProvaMark size={56} className="mx-auto" />
          <h1 className="text-4xl font-semibold text-gray-900">Prova</h1>
          <p className="font-serif italic text-gray-500">Prepare for every performance, one run-through at a time.</p>
        </div>
      <div className="bg-white border border-gray-200/70 rounded-3xl p-8 shadow-md space-y-6">
        <p className="text-sm font-medium text-gray-700 text-center">{isSignUp ? "Create your account" : "Sign in to continue"}</p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium text-gray-600">Email</label>
            <input
              type="email"
              className="border border-gray-200 rounded-xl px-3 py-2.5 text-sm placeholder:text-gray-400 transition-shadow focus:outline-none focus:border-indigo-300 focus:ring-4 focus:ring-indigo-100"
              value={email}
              onChange={function(e) { setEmail(e.target.value); }}
              placeholder="you@email.com"
              required
            />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium text-gray-600">Password</label>
            <input
              type="password"
              className="border border-gray-200 rounded-xl px-3 py-2.5 text-sm placeholder:text-gray-400 transition-shadow focus:outline-none focus:border-indigo-300 focus:ring-4 focus:ring-indigo-100"
              value={password}
              onChange={function(e) { setPassword(e.target.value); }}
              placeholder="••••••••"
              required
              minLength={6}
            />
          </div>

          {error && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{error}</p>}
          {message && <p className="text-sm text-green-700 bg-green-50 rounded-lg px-3 py-2">{message}</p>}

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-indigo-600 text-white py-2.5 rounded-full text-sm font-medium shadow-sm hover:bg-indigo-700 transition-colors disabled:opacity-40"
          >
            {loading ? "..." : isSignUp ? "Sign Up" : "Sign In"}
          </button>
        </form>

        <p className="text-center text-sm text-gray-500">
          {isSignUp ? "Already have an account?" : "Don't have an account?"}{" "}
          <button
            onClick={function() { setIsSignUp(!isSignUp); setError(""); setMessage(""); }}
            className="text-indigo-600 font-medium hover:underline"
          >
            {isSignUp ? "Sign In" : "Sign Up"}
          </button>
        </p>
      </div>
      </div>
    </div>
  );
}
