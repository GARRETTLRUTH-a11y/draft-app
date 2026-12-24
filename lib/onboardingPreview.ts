import { ReviewError } from "./dynasty";
import type { Edition } from "./handbook";
import { validateProfile, type Claim, type inviteSettings } from "./onboarding";
import type { School } from "./onboardingTeams";
import type { SeasonData } from "./season";

// A stateless walkthrough. Only the commissioner client keeps the draft.
// This receives read functions, never a database client, invite or credentials.
type Reads = {
  revision: () => Promise<number>;
  edition: (revision: number) => Promise<Edition>;
  claims: () => Promise<Claim[]>;
  programs: () => Promise<{
    schools: School[];
    synced: string | null;
    league: string;
  }>;
};
export async function walkthrough(
  room: SeasonData,
  settings: Omit<ReturnType<typeof inviteSettings>, "recipient">,
  input: Record<string, unknown>,
  reads: Reads,
) {
  const { stage } = input;
  const revision = await reads.revision();
  const base = {
    year: room.seasonYear,
    cap: settings.cap,
    revision,
    handle: "preview.coach",
  };
  if (stage === "rules" || input.revision !== revision)
    return {
      ...base,
      step: "rules",
      changed: stage !== "rules",
      book: await reads.edition(revision),
    };
  if (input.accepted !== true)
    throw new ReviewError("Review and accept the latest rules first.");
  if (stage === "agree") return { ...base, step: "profile" };
  if (stage !== "profile" && stage !== "join")
    throw new ReviewError("Restart the preview to continue.");
  const profile = validateProfile(input.profile, room, await reads.claims());
  const { schools, synced, league } = await reads.programs();
  if (stage === "profile")
    return {
      ...base,
      step: "team",
      schools,
      synced,
      profile,
      version: revision,
    };
  const school = schools.find((s) => s.name === input.team);
  if (!school || school.stars !== input.stars)
    throw new ReviewError(
      "Availability changed. Refresh your choices before confirming.",
    );
  return {
    ...base,
    step: "welcome",
    profile,
    team: school.name,
    stars: school.stars,
    league,
    method: settings.method,
    instructions: settings.instructions,
  };
}
