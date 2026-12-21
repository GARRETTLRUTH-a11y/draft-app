import { NextResponse, type NextRequest } from "next/server";
import { isGenesisPreview } from "./lib/previewScope";

// Room access goes through the owner or scoped coach handlers.
// Keep old bot handlers, direct editing pages and reminder jobs out of its UI.
export function proxy(request: NextRequest) {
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
