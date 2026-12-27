export const zones = {
  Eastern: "America/New_York",
  Central: "America/Chicago",
  Mountain: "America/Denver",
  Arizona: "America/Phoenix",
  Pacific: "America/Los_Angeles",
  Alaska: "America/Anchorage",
  Hawaii: "Pacific/Honolulu",
  Atlantic: "America/Halifax",
};
export const labels = {
  name: "Display name / nickname",
  discord: "Discord username",
  platform: "Platform",
  tag: "Platform username",
  dynastyName: "Dynasty screen name",
  zone: "Time zone",
};
export type Field = keyof typeof labels;
export const fields = Object.keys(labels) as Field[];
export type Contact = {
  name: string;
  discord: string | null;
  platform: "PS" | "Xbox" | "PC" | null;
  tag: string | null;
  dynastyName: string | null;
  zone: keyof typeof zones | null;
};
export type Profile = Partial<Contact>;
export type ContactUpdate = {
  id: number;
  revision: string;
  changes: Profile | null;
};
