// Keep one- and two-star prospects in the surrounding type. A numeric
// label makes each rating legible even without color or a wide column.
export function RecruitStars({ stars }: { stars: number }) {
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) return <>Unrated</>;
  return (
    <span
      className="gd-stars"
      data-stars={stars}
      aria-label={stars + (stars === 1 ? " star" : " stars")}
    >
      {stars}★
    </span>
  );
}
// Short recruiting headlines arrive as a compact rating followed by text.
// Keep the strings shared with the plain-text Discord formatter intact.
export function RecruitingText({ text }: { text: string }) {
  const rating = /(?:^|(?<=\s))([0-5])★/.exec(text);
  return rating ? (
    <>
      {text.slice(0, rating.index)}
      <RecruitStars stars={Number(rating[1])} />
      {text.slice(rating.index + rating[0].length)}
    </>
  ) : (
    <>{text}</>
  );
}
