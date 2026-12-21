export const returnKey = "genesis.preview.destination";
export const callbackPath = "/login/callback";
export function destination(value: string | null) {
  return value &&
    /^\/(?:coach|commissioner|teams|newsroom|legacy|history|weekly-preview|recruiting|sportsbook)?(?:#(?:weekly|draft|lines|discord))?$/.test(
      value,
    )
    ? value
    : "/coach";
}
