// Never cache an account page, API response or draft state.
self.addEventListener("fetch", (event) => {
  if (
    event.request.mode !== "navigate" ||
    new URL(event.request.url).origin !== self.location.origin
  )
    return;
  event.respondWith(
    fetch(event.request).catch(
      () =>
        new Response(
          '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Genesis Dynasty</title><body style="background:#101114;color:white;font:17px system-ui;margin:18vh 9vw"><b style="color:#eec35a">GENESIS DYNASTY</b><h1>You’re offline</h1><p>Reconnect to see current check-ins, lines and scores.</p><a style="color:#eec35a" href="">Try again</a></body>',
          {
            headers: {
              "Content-Type": "text/html; charset=utf-8",
              "Cache-Control": "no-store",
            },
            status: 503,
          },
        ),
    ),
  );
});
