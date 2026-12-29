# @narrakit/web

Import `@narrakit/web/narrakit.css` once. Supply the page contract functions and a
decoded bundle. The host owns the media element or native player, blob URLs, timing
data, background playback, chapter changes and lock-screen controls. The follower
does no loading and has no audio lifetime.

```ts
import { bind } from "@narrakit/web";

const reader = bind(article, bundle, {
  locate, announce,
  container: viewport, // omit for window
  onSeek(ms) { if (playing) player.seek(ms); },
  onFollowing(active) { backButton.hidden = active; },
});
backButton.onclick = () => reader.resumeFollowing();
reader.update(mediaTimeMs); // one sample per animation frame during playback
reader.rebind(newArticle, newViewport); // or rebind() after an in-place redraw
reader.destroy(); // chapter change or unmount
```

With a sparse native clock, use `update(ms, playbackRate)` every 250 ms while playing.
Interpolation stops after 350 ms without a fresh sample. Send `update(ms)` on pause,
seek or buffering. Stop sending ticks in the background and send a fresh sample on
foregrounding. Send the duration at the end to clear the cue. Use one clock at a time.

Pass the renderer's `locate(root, id, target)` and `announce(root, place)` directly.
Only contract 4 bundles light up. Missing ids leave the page alone. Changed blocks
get a whole-block outline. A host that knows about a drag can call `stopFollowing()`.
Use `canScroll` to temporarily veto movement and `margin` for sticky controls.
Set `overlay: true` for browsers with broken CSS highlight repainting. Call
`rebind()` after layout changes such as a font or viewport change in overlay mode.
The overlay requires an article that can contain an absolutely positioned layer.
Set `--nk-caption-space` on the body to leave room for playback controls.
