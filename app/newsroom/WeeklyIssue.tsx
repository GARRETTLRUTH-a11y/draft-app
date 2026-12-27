"use client";
import {WeeklyWinner} from "../film-vault/Vault";
import "../film-vault/film.css";
import type { PublishedWeek } from "@/lib/weeklyMirror";
import { Fragment } from "react";
import "./issue.css";

const tokens =
  /(\*\*.+?\*\*|<@&\d+>|<:gd_\w+:\d+>|<t:\d+:\w>|\[[^\]]+\]\(<?https:\/\/[^\s>]+>?\))/g;
function inline(line: string, issue: PublishedWeek) {
  return line.split(tokens).map((v, i) => {
    if (!v || i % 2 === 0) return v;
    if (v.startsWith("**"))
      return <b key={i}>{inline(v.slice(2, -2), issue)}</b>;
    if (v.startsWith("<@&")) {
      const team = issue.schools[v.slice(3, -1)];
      return team ? (
        <a
          key={i}
          className="wi-school"
          href={"/teams?school=" + encodeURIComponent(team.name)}
          style={{
            borderColor: team.color,
            color: "color-mix(in srgb," + team.color + " 48%,white)",
          }}
        >
          {team.name}
        </a>
      ) : (
        "Team"
      );
    }
    if (v.startsWith("<:"))
      return (
        <img
          className="wi-logo"
          key={i}
          src={
            "https://cdn.discordapp.com/emojis/" +
            v.split(":")[2].slice(0, -1) +
            ".png?size=64"
          }
          alt=""
          loading="lazy"
        />
      );
    if (v.startsWith("<t:")) {
      const time = new Date(Number(v.split(":")[1]) * 1000);
      return (
        <time key={i}>
          {time.toLocaleString("en-US", {
            weekday: "short",
            month: "short",
            day: "numeric",
            hour: "numeric",
            minute: "2-digit",
            timeZoneName: "short",
          })}
        </time>
      );
    }
    const [name, url] = v.slice(1, -1).split("](");
    return (
      <a
        key={i}
        href={
          name === "Rankings" ? "/newsroom#rankings" : url.replace(/[<>]/g, "")
        }
      >
        {name}
      </a>
    );
  });
}
export function WeeklyIssue({ issue }: { issue: PublishedWeek }) {
  const sections = issue.parts.flatMap(({ text }, i) => {
    const title = text.split("\n").find((l) => /^##? /.test(l));
    return title && i > 0 && !title.includes("Tier ")
      ? [{ i, title: title.replace(/^#+ /, "").split(" · ")[0] }]
      : [];
  });
  let recapGroup = "";
  let gameNumber = 0;
  let inAwards = false;
  return (
    <div className="wi" id="weekly-top">
      <nav aria-label="Weekly preview index">
        <b>Jump To</b>
        {sections.map(({ i, title }) => (
          <a key={i} href={"#weekly-" + i}>
            {title}
          </a>
        ))}
        <a href={issue.url}>Open In Discord ↗</a>
      </nav>
      <div className="wi-body">
        {issue.parts.map(({ text, image }, i) => {
          const lines = text
            .split("\n")
            .filter((v) => !/^(?:━+|─+.*─+)$/.test(v));
          const title = lines[0].replace(/^#+ /, "");
          return (
            <div id={"weekly-" + i} key={i}>
              {lines.map((line, j) => {
                if (!line.trim()) return null;
                if (/^##? /.test(line)) {
                  recapGroup = line.match(/(PvP|CPU) Recaps/)?.[1] ?? "";
                  gameNumber = 0;
                }
                const marker = recapGroup && line.startsWith("### ")
                  ? recapGroup + " " + ++gameNumber
                  : "";
                if (/^#{1,3} /.test(line))
                  inAwards = line.includes("Weekly Superlatives");
                const content = inline(line.replace(/^#{1,3} /, ""), issue);
                return (
                  <Fragment key={j}>
                    {line.startsWith("# ") ? (
                      i === 0 ? (
                        <h1>{content}</h1>
                      ) : (
                        <h2>{content}</h2>
                      )
                    ) : line.startsWith("## ") ? (
                      <h2>{content}</h2>
                    ) : line.startsWith("### ") ? (
                      <h3 className={marker ? "wi-game" : undefined}>
                        {marker && <span className="wi-number">{marker}</span>}
                        {content}
                      </h3>
                    ) : (
                      <p
                        className={
                          inAwards && line.startsWith("**")
                            ? "wi-award"
                            : j && !lines[j - 1]
                              ? "wi-gap"
                              : ""
                        }
                      >
                        {content}
                      </p>
                    )}
                    {j === 0 && image && (
                      <a
                        href={image}
                        onClick={(e) => {
                          if (image.startsWith("data:")) {
                            e.preventDefault();
                            const w = window.open("", "_blank");
                            if (w) {
                              w.opener = null;
                              const img = w.document.createElement("img");
                              img.src = image;
                              img.style.maxWidth = "100%";
                              w.document.body.appendChild(img);
                            }
                          }
                        }}
                        className="wi-art"
                        target="_blank"
                        rel="noreferrer"
                      >
                        <img
                          loading={i ? "lazy" : "eager"}
                          src={image}
                          alt={title + " graphic · Open full size"}
                        />
                      </a>
                    )}
                  </Fragment>
                );
              })}
            </div>
          );
        })}
        {issue.season != null && issue.week != null && <WeeklyWinner season={issue.season} week={issue.week-2}/>}
        <a href="#weekly-top">↑ Back To Headlines</a>
      </div>
    </div>
  );
}
