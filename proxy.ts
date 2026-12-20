import { NextResponse, type NextRequest } from "next/server";
import { isGenesisPreview } from "./lib/previewScope";

// This deployment can read the room only through the commissioner review.
// Keep old bot handlers, direct editing pages and reminder jobs out of its UI.
export function proxy(request: NextRequest) {
  if (!isGenesisPreview()) return NextResponse.next();
  const path = request.nextUrl.pathname;
  if (path.startsWith("/api/")) {
    // Only the owner can change temporary preview flags. No room writes.
    if (
      path === "/api/genesis/commissioner" &&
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
      "/commissioner",
      "/weekly-preview",
      "/sportsbook",
      "/teams",
      "/recruiting",
      "/dynasty-preview",
      "/login",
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
