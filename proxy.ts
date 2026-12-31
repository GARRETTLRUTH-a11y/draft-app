import { leagueOrigin } from "./lib/leagueShare";
import { NextResponse, type NextRequest } from "next/server";
import { isGenesisPreview } from "./lib/previewScope";

// Room access goes through the owner or scoped coach handlers.
// Keep old bot handlers, direct editing pages and reminder jobs out of its UI.
export function proxy(request: NextRequest) {
  // Browsers isolate session storage by origin. Keep old bookmarks and
  // Discord links on the same host as sign-in. Leave APIs, bot interactions,
  // assets, previews and account callbacks on their original endpoints.
  const url = request.nextUrl;
  if (
    process.env.VERCEL_ENV === "production" &&
    process.env.GENESIS_RELEASE_MODE === "members" &&
    url.hostname === "cfb-draft.vercel.app" &&
    // Invite sign-in must retain this origin's sessionStorage through OAuth.
    url.pathname !== "/onboarding" &&
    !(
      url.pathname === "/" &&
      request.cookies.get("genesis_invite_login")?.value === "1"
    ) &&
    request.method === "GET" &&
    (request.headers.get("accept") || "").includes("text/html") &&
    !/^\/(?:api|_next|auth|login\/callback|link-discord)(?:\/|$)/.test(
      url.pathname,
    ) &&
    ![
      "code",
      "token",
      "token_hash",
      "access_token",
      "refresh_token",
      "error",
    ].some((k) => url.searchParams.has(k))
  ) {
    const canonical = new URL(leagueOrigin);
    canonical.pathname = url.pathname;
    canonical.search = url.search;
    return NextResponse.redirect(canonical, 307);
  }
  if (!isGenesisPreview()) return NextResponse.next();
  const path = request.nextUrl.pathname;
  if (path.startsWith("/api/")) {
    if (path === "/api/genesis/discord" && request.method === "POST")
      return NextResponse.next();
    // Only preview-specific handlers may write to the private register.
    if (
      [
        "/api/genesis/launch",
        "/api/genesis/week",
        "/api/genesis/room",
        "/api/genesis/coach",
        "/api/genesis/commissioner",
        "/api/genesis/legacy",
      ].includes(path) &&
      ["GET", "PUT"].includes(request.method)
    )
      return NextResponse.next();
    if (
      [
        "/api/genesis/newsroom",
        "/api/genesis/history",
        "/api/genesis/sportsbook",
        "/api/genesis/teams",
        "/api/genesis/recruiting",
        "/api/genesis/recruiting/scheduled",
        "/api/genesis/preview",
        "/api/genesis/preview/scheduled",
      ].includes(path) &&
      request.method === "GET"
    )
      return NextResponse.next();
    return NextResponse.json({ error: "Read-only preview." }, { status: 403 });
  }
  if (
    ![
      "/",
      "/newsroom",
      "/history",
      "/legacy",
      "/commissioner",
      "/commissioner/launch",
      "/weekly-preview",
      "/sportsbook",
      "/teams",
      "/recruiting",
      "/dynasty-preview",
      "/login",
      "/login/callback",
      "/coach",
      "/icon",
      "/apple-icon",
      "/opengraph-image",
    ].includes(path)
  ) {
    return NextResponse.redirect(new URL("/", request.url));
  }
  return NextResponse.next();
}
export const config = {
  matcher: ["/((?!_next/|.*\\.[^/]+$).*)", "/api/:path*"],
};
