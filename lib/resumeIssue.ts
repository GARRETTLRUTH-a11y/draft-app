import { sealEdition, checkEdition } from "./editionSeal";
import { ReviewError } from "./dynasty";
import type { Issue } from "./magazine";

export function resumeIssue(issue: Issue, existing: string[]) {
  const posts = [...issue.posts];
  const heading = (s: string) =>
    s.split("\n").find((l) => /^#{1,2} /.test(l)) ?? "";
  if (
    !existing.length ||
    existing.length > posts.length ||
    !existing[0].endsWith("**Jump to**") ||
    !checkEdition(posts)
  )
    throw new ReviewError(
      "Check the cover and edition length before completing this preview.",
    );
  for (const [i, s] of existing.entries()) {
    if (
      heading(s) !== heading(posts[i]) ||
      (!heading(s) && s.split("\n")[0] !== posts[i].split("\n")[0])
    )
      throw new ReviewError(
        "The published section order differs at post " +
          (i + 1) +
          ". Check the channel.",
      );
    posts[i] = s;
  }
  const last = posts.length - 1;
  posts[last] = posts[last].replace(
    /#edition-[a-f0-9]{32}/,
    "#edition-" + "0".repeat(32),
  );
  sealEdition(posts);
  if (!checkEdition(posts) || existing.some((s, i) => s !== posts[i]))
    throw new ReviewError("Check the edition footer.");
  return { ...issue, posts };
}
