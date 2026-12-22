"use client";
import { useEffect, useState } from "react";
import { restoreLeagueSection } from "@/lib/leagueNavigation";
import { paths, type Kind } from "@/lib/historyDesk";
export function useArchiveTab() {
  const [tab, choose] = useState<Kind>();
  useEffect(() => {
    const update = () => {
      restoreLeagueSection();
      choose(
        location.pathname === "/history"
          ? location.hash === "#season-summary"
            ? "season"
            : location.hash === "#cfb-hall-of-fame"
              ? "hall"
              : undefined
          : undefined,
      );
    };
    const id = setTimeout(update, 0);
    window.addEventListener("hashchange", update);
    window.addEventListener("popstate", update);
    return () => {
      clearTimeout(id);
      window.removeEventListener("hashchange", update);
      window.removeEventListener("popstate", update);
    };
  }, []);
  return tab;
}
export function HistoryTabs({
  links,
  path,
}: {
  links: string[][];
  path: string;
}) {
  const tab = useArchiveTab();
  return links.map(([url, label]) => (
    <a
      key={url}
      href={url}
      aria-current={url === (tab ? paths[tab] : path) ? "page" : undefined}
    >
      {label}
    </a>
  ));
}
