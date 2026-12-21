export const callbackReceipt = "genesis.preview.returned";
export const returnKey = "genesis.preview.destination";
export const callbackPath = "/login/callback";
export function destination(value: string | null) {
  return value &&
    /^\/(?:coach|commissioner(?:\/launch)?|teams|newsroom|legacy|history|weekly-preview|recruiting|sportsbook)?(?:#(?:weekly|draft|lines|discord))?$/.test(
      value,
    )
    ? value
    : "/coach";
}
