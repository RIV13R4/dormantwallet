"use client";
import { useState } from "react";
import { send } from "@/components/actions";

export function LoginForm() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form method="post" className="space-y-4" onSubmit={async (e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      setBusy(true);
      try { await send("POST", "/api/auth/login", { username: f.get("username"), password: f.get("password") }); location.href = "/"; } catch (x) { setError((x as Error).message); setBusy(false); }
    }}>
      <label className="block"><span className="lbl">User</span><input name="username" className="field" autoComplete="username" autoFocus required /></label>
      <label className="block"><span className="lbl">Password</span><input name="password" type="password" className="field" autoComplete="current-password" required /></label>
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      <button className="btn btn-main w-full" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
    </form>
  );
}
