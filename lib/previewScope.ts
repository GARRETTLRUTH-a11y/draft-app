export function isGenesisPreview() {
  return (
    process.env.VERCEL_ENV === "preview" &&
    process.env.VERCEL_GIT_COMMIT_REF === "preview/genesis-dynasty-sync"
  );
}
