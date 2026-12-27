// The same destinations drive the league directory and each report's local links.
export type Destination = [href: string, label: string, keywords?: string];
export type Section = { title: string; links: Destination[] };
export const reports: Record<string, Section> = {
  news: {
    title: "This week",
    links: [
      ["/newsroom", "Rankings & Results", "news power scoreboard"],
      ["/gameday", "Game Day", "preview matchups schedule"],
      ["/sportscenter", "SportsCenter", "recap highlights"],
      ["/awards", "Weekly Awards", "players of the week"],
    ],
  },
  teams: {
    title: "Teams",
    links: [
      ["/teams", "Team Dashboard", "schedule schools"],
      ["/programs", "Rosters & Development", "programs transfer portal nil"],
      ["/recruiting", "Recruiting Center", "commits classes"],
    ],
  },
  history: {
    title: "History",
    links: [
      ["/history", "Record Books", "rivalries"],
      ["/history#season-summary", "Season Summary"],
      ["/history#cfb-hall-of-fame", "CFB Hall of Fame"],
      ["/history#coach-graveyard", "Coach Graveyard"],
    ],
  },
  leaders: {
    title: "Leaders",
    links: [
      ["/stats", "Stat Leaders", "statistics"],
      ["/legacy", "Coach Legacy", "standings"],
      ["/coaches", "Coaching Résumés", "records resumes"],
      ["/#picks/leaderboard", "Betting Leaders", "leaderboard sportsbook"],
    ],
  },
  media: {
    title: "Media",
    links: [
      ["/film-vault", "Film Vault", "play of the week videos highlights"],
      ["/history/images", "ChatGPT Imaging", "images gallery photos"],
    ],
  },
};

export function directory(root: string): Section[] {
  return [
    {
      title: reports.news.title,
      links: [
        ...reports.news.links,
        ["/recruiting#updates", "Recruiting Updates", "commits"],
        ["/markets", "Betting Center", "parlays futures sportsbook"],
      ],
    },
    {
      title: reports.teams.title,
      links: [
        ...reports.teams.links,
        ["/programs?view=depth", "Depth Chart", "roster"],
        ["/programs?view=tracker", "Player Tracker", "roster"],
        ["/programs?view=scouting", "Recruiting Intelligence", "scouting"],
      ],
    },
    {
      title: "League",
      links: [
        ["/contacts", "Contacts", "coaches discord"],
        ["/rules", "Rulebook", "rules"],
        [root + "#draft", "Annual Draft", "team assignments"],
        ["/league", "My Leagues"],
      ],
    },
    reports.history,
    {
      ...reports.leaders,
      links: reports.leaders.links.map(([url, label, tags]): Destination => [
        url.startsWith("/#") ? root + url.slice(1) : url,
        label,
        tags,
      ]),
    },
    reports.media,
  ];
}
