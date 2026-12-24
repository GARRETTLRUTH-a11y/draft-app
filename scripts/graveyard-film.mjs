// Temporary private media migration. Never publish a story from a build.
import { mkdtemp, writeFile, readFile, rm, chmod } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
const run = promisify(execFile);
export async function prepareFilm(db, rows) {
  const id = "1472426877258830025";
  if (
    !rows.some(
      (r) =>
        r.id === "discord-" + id && r.kind === "graveyard" && r.missing === 1,
    )
  )
    throw Error("snapshot");
  const bucket = "genesis-history-media",
    source = "genesis-history-files";
  if ((await db.storage.getBucket(source)).data?.public !== false)
    throw Error("source");
  if (!(await db.storage.getBucket(bucket)).data)
    await db.storage.createBucket(bucket, {
      public: false,
      fileSizeLimit: 52428800,
      allowedMimeTypes: ["video/mp4", "image/jpeg"],
    });
  if ((await db.storage.getBucket(bucket)).data?.public !== false)
    throw Error("bucket");
  const store = db.storage.from(bucket),
    prefix = "graveyard/" + id;
  const existing =
    (await store.list("graveyard")).data?.map((x) => x.name) ?? [];
  if (existing.includes(id + ".mp4") && existing.includes(id + ".jpg")) {
    console.log("Genesis coaching film ready");
    return;
  }
  const inputs = db.storage.from(source);
  const files = (await inputs.list("graveyard")).data?.filter(
    (f) => f.name.startsWith(id + "-") && /^\d+-\d+\.mov$/.test(f.name),
  );
  if (files?.length !== 1) throw Error("recording");
  const dir = await mkdtemp(join(tmpdir(), "genesis-film-"));
  let step = "tool";
  try {
    const binary = join(dir, "ffmpeg");
    const options = {
      cwd: dir,
      env: { PATH: process.env.PATH, HOME: dir },
      timeout: 110000,
    };
    const tar = await fetch(
      "https://registry.npmjs.org/@ffmpeg-installer/linux-x64/-/linux-x64-4.1.0.tgz",
      { redirect: "error", signal: AbortSignal.timeout(24000) },
    );
    const bytes = Buffer.from(await tar.arrayBuffer());
    if (
      !tar.ok ||
      createHash("sha512").update(bytes).digest("base64") !==
        "Y5BWhGLU/WpQjOArNIgXD3z5mxxdV8c41C+U15nsE5yF8tVcdCGet5zPs5Zy3Ta6bU7haGpIzryutqCGQA/W8A=="
    )
      throw Error();
    await writeFile(join(dir, "bin.tgz"), bytes);
    await run(
      "tar",
      ["-xzf", "bin.tgz", "--strip-components=1", "package/ffmpeg"],
      options,
    );
    await chmod(binary, 0o700);
    step = "download";
    const original = (await inputs.download("graveyard/" + files[0].name)).data;
    if (!original?.size || original.size > 52428800) throw Error();
    await writeFile(
      join(dir, "input.mov"),
      Buffer.from(await original.arrayBuffer()),
    );
    console.log("Genesis coaching film source bytes", original.size);
    step = "transcode";
    const args = [
      "-hide_banner",
      "-loglevel",
      "error",
      "-nostdin",
      "-protocol_whitelist",
      "file",
      "-f",
      "mov",
      "-i",
      "input.mov",
    ];
    await run(
      binary,
      [
        ...args,
        "-map",
        "0:v:0",
        "-map",
        "0:a:0?",
        "-map_metadata",
        "-1",
        "-vf",
        "scale=w='min(iw,1280)':h='min(ih,1280)':force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1,fps=30",
        "-c:v",
        "libx264",
        "-threads",
        "3",
        "-pix_fmt",
        "yuv420p",
        "-preset",
        "veryfast",
        "-crf",
        "22",
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        "-movflags",
        "+faststart",
        "output.mp4",
      ],
      options,
    );
    step = "poster";
    await run(
      binary,
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-nostdin",
        "-i",
        "output.mp4",
        "-vf",
        "thumbnail=90,scale='min(850,iw)':-2",
        "-frames:v",
        "1",
        "-q:v",
        "3",
        "output.jpg",
      ],
      options,
    );
    step = "validate";
    await run(
      binary,
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-xerror",
        "-i",
        "output.mp4",
        "-f",
        "null",
        "-",
      ],
      options,
    );
    for (const [ext, contentType] of [
      ["jpg", "image/jpeg"],
      ["mp4", "video/mp4"],
    ]) {
      const data = await readFile(join(dir, "output." + ext));
      if (!data.length || data.length > 52428800) throw Error();
      step = "save " + ext;
      if (
        !existing.includes(id + "." + ext) &&
        (
          await store.upload(prefix + "." + ext, data, {
            contentType,
            upsert: false,
          })
        ).error
      )
        throw Error();
      console.log("Genesis coaching film verified", ext, data.length);
    }
    const link = (await store.createSignedUrl(prefix + ".mp4", 60)).data
      ?.signedUrl;
    if (!link) throw Error();
    const probe = await fetch(link, {
      headers: { range: "bytes=0-127" },
      redirect: "error",
    });
    console.log(
      "Genesis coaching film seek",
      probe.status,
      probe.headers.get("content-type"),
    );
    await probe.body?.cancel();
  } catch {
    throw Error(step);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
