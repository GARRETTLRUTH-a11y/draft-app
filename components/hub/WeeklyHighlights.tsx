"use client";
import { useState, useEffect } from "react";
import { TeamLogo } from "@/components/School";
import { features } from "@/lib/playerDashboard";
import type { NewsFeed } from "@/lib/newsroom";
import { RecruitingText } from "@/components/RecruitStars";

export function WeeklyHighlights({ news }: { news: NewsFeed | null }) {
  const slides = features(news);
  const [index, setIndex] = useState(0);
  const [stopped, pause] = useState<boolean | null>(null);
  const [reduced, reduce] = useState(true);
  const [hover, hold] = useState(false);
  const [focused, focus] = useState(false);
  const paused = stopped ?? reduced;
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => reduce(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);
  const count = slides.length;
  useEffect(() => {
    if (paused || hover || focused) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) setIndex((i) => (i + 1) % count);
    }, 8500);
    return () => clearInterval(timer);
  }, [count, paused, hover, focused]);
  const position = index % count;

  return (
    <section
      className="pd-banner"
      aria-roledescription="carousel"
      aria-label="Around Genesis"
      onMouseEnter={() => hold(true)}
      onMouseLeave={() => hold(false)}
      onFocus={() => focus(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) focus(false);
      }}
    >
      <div className="pd-banner-bar">
        <span className="pd-label">Around Genesis</span>
        <button
          type="button"
          aria-label={paused ? "Play headlines" : "Pause headlines"}
          onClick={() => {
            if (paused) {
              hold(false);
              focus(false);
            }
            pause(!paused);
          }}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="currentColor"
            aria-hidden="true"
          >
            <path
              d={paused ? "M4 2l10 6-10 6Z" : "M3 2h4v12H3zM10 2h4v12h-4z"}
            />
          </svg>
        </button>
      </div>
      <div className="pd-slide" aria-live={paused ? "polite" : "off"}>
        {slides.map((slide, i) => (
          <a
            key={slide.label}
            href={slide.href}
            aria-hidden={i !== position}
            tabIndex={i === position ? 0 : -1}
          >
            <span className="pd-label">{slide.label}</span>
            <h2>{slide.title}</h2>
            <div className="pd-detail">
              {slide.teams.map((t) => (
                <TeamLogo key={t} name={t} size={26} />
              ))}
              <span>
                <RecruitingText text={slide.detail} />
              </span>
            </div>
            <span className="pd-read">{slide.action} →</span>
          </a>
        ))}
      </div>
      <div className="pd-pages">
        {slides.map((s, i) => (
          <button
            key={s.label}
            type="button"
            aria-current={i === position ? "true" : undefined}
            aria-label={"Show " + s.label}
            onClick={() => {
              pause(true);
              setIndex(i);
            }}
          >
            <span />
          </button>
        ))}
      </div>
    </section>
  );
}
