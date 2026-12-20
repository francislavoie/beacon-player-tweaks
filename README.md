# Beacon Player Tweaks

A userscript for [beacon.tv](https://beacon.tv) that:

- **Remembers your subtitle settings.** The subtitle track (e.g. English / Off) and the style you pick in
  *Settings → Subtitle Settings* (font size, color, background, edge…) persist across page reloads and
  when moving between videos.
- **Adds an audio compressor toggle** to the player control bar, next to the volume button. It evens out
  loud and quiet moments using a Web Audio
  [`DynamicsCompressorNode`](https://developer.mozilla.org/en-US/docs/Web/API/DynamicsCompressorNode).
  It's a port of [FrankerFaceZ](https://www.frankerfacez.com/)'s Twitch player compressor, with the same
  default settings and icon. Its on/off state is remembered.
- **Keeps subtitles still while seeking.** They no longer jump up while the video buffers after a seek.
- **Hides the controls when you stop moving the mouse,** even if the pointer left the window while it
  was over the control bar (where the player would otherwise keep them up forever).

## Install

1. Install a userscript manager: [Violentmonkey](https://violentmonkey.github.io/) (recommended) or
   [Tampermonkey](https://www.tampermonkey.net/).
2. Install the script from
   [Greasy Fork](https://greasyfork.org/en/scripts/608210-beacon-player-tweaks) or directly from
   [GitHub](https://github.com/francislavoie/beacon-player-tweaks/raw/main/beacon-player-tweaks.user.js).

## Why subtitle settings weren't remembered

Beacon's site passes a fixed subtitle style to the player every time it starts a video, which overrides
the style the player saved. The player also doesn't save anything if you rejected the cookie banner.
This script keeps its own copy of your choices and re-applies them to every player.

## Notes

- After a full page reload, the compressor turns on when you start playback. Browsers don't allow web
  audio processing before you interact with the page.
- The compressor only applies to streamed (HLS) video, which is what Beacon uses.

## License

[Apache License 2.0](LICENSE). Includes code and icons adapted from
[FrankerFaceZ](https://github.com/FrankerFaceZ/FrankerFaceZ) (Copyright 2016 Dan Salvato LLC,
Apache License 2.0); see [NOTICE](NOTICE).

Not affiliated with Beacon, Critical Role or JW Player.
