// Use the league's original, full-resolution banner for shared member links.
export function leagueShare(title: string, description: string) {
  const images = [
    {
      url: "https://cfb-draft.vercel.app/genesis-week.png",
      width: 1600,
      height: 901,
      alt: "Genesis Dynasty · College Football 27",
    },
  ];
  return {
    title,
    description,
    openGraph: { title, description, siteName: "Genesis Dynasty", images },
    twitter: {
      card: "summary_large_image" as const,
      title,
      description,
      images,
    },
  };
}
