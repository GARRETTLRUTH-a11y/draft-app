import { ImageResponse } from "next/og";
import { createElement as h, type CSSProperties, type ReactNode } from "react";
import type { Art } from "./magazine";
const div = (style: CSSProperties, ...children: ReactNode[]) =>
  h("div", { style: { display: "flex", ...style } }, ...children);
export async function graphic({ title, rows, label }: Art) {
  const gold = "#ffd05b",
    mint = "#68ebcd",
    height = 344 + rows.length * 67;
  const image = new ImageResponse(
    div(
      {
        width: 1080,
        height,
        flexDirection: "column",
        background: "linear-gradient(125deg,#101b36,#132e43 72%,#07534e)",
        color: "#ffffff",
        padding: "44px 58px",
        borderTop: "12px solid " + gold,
      },
      div(
        {
          alignItems: "center",
          justifyContent: "space-between",
          fontSize: 25,
          letterSpacing: 3,
        },
        div({ color: mint }, "GENESIS   /   DYNASTY"),
        div({}, label),
      ),
      div(
        { fontSize: 75, fontWeight: 700, marginTop: 23, letterSpacing: -3 },
        title,
      ),
      div({
        marginTop: 20,
        backgroundColor: mint,
        height: 4,
        width: 96,
        marginBottom: 18,
      }),
      ...rows.map((row, i) =>
        div(
          {
            height: 67,
            borderBottom: "1px solid #416277",
            alignItems: "center",
            color: i === 0 ? gold : "#ffffff",
            fontSize: Math.min(40, Math.floor(1410 / Math.max(row.length, 1))),
            whiteSpace: "pre",
          },
          row,
        ),
      ),
      div(
        { fontSize: 21, marginTop: 24, letterSpacing: 4, color: mint },
        "GENESISCFB.COM     /     SPORTSCENTER",
      ),
    ),
    { width: 1080, height },
  );
  const bytes = await image.arrayBuffer();
  if (new Uint8Array(bytes)[0] !== 137) throw Error("Graphic unavailable");
  return new Blob([bytes], { type: "image/png" });
}
