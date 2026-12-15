import { NextResponse, type NextRequest } from "next/server";

/** Content policy with a fresh nonce per page: only the application's own scripts can run. */
export function middleware(req: NextRequest) {
  // The Recovery Lab document brings its own, much stricter policy (see src/app/recovery-lab/route.ts).
  if (req.nextUrl.pathname === "/recovery-lab") return NextResponse.next();
  const nonce = btoa(crypto.randomUUID());
  const csp = [
    "default-src 'self'", `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`, "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:", "font-src 'self'", "connect-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
  ].join("; ");
  const headers = new Headers(req.headers);
  headers.set("x-nonce", nonce);
  headers.set("content-security-policy", csp);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set("content-security-policy", csp);
  return res;
}
export const config = { matcher: [{ source: "/((?!_next/static|_next/image|favicon|icon).*)", missing: [{ type: "header", key: "next-router-prefetch" }] }] };
