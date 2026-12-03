# Forest screensaver for macOS

A `.saver` that plays the forest and farm flyovers full screen, entirely offline: the built web app is bundled inside the screensaver and served to an embedded WebKit view through a private `forest://` URL scheme.

## Build and install

Needs Node and the Xcode Command Line Tools (`xcode-select --install`); full Xcode is not required.

```bash
npm run saver:mac            # builds screensaver/mac/build/Forest.saver
npm run saver:mac:install    # builds and installs it for your user
```

Then open **System Settings → Screen Saver**, scroll to **Other**, and choose **Forest**. To try it without waiting: hover a corner you've set as a hot corner, or run `open -a ScreenSaverEngine`.

## What it plays

`screensaver/mac/saver.json` sets the playlist. Edit that file and rebuild (`npm run saver:mac:install`). Don't edit the copy inside the installed bundle: any change there breaks the bundle's code signature, and macOS may refuse to load it.

| key | default | meaning |
|---|---|---|
| `scenes` | 4 forests + 5 farms; unknown entries are skipped, and an empty list plays the defaults | `forest:<rainforest\|indian\|himalayan\|coastal\|arid>`, `farm:<wheat\|rice\|sugarcane\|maize\|bajra\|mustard\|cotton\|sunflower\|chilli>`, `garden` |
| `minutes` | 3 | time on each scene |
| `fps` | 30 | frame cap (keeps fans quiet) |
| `dayStart`, `dayEnd` | 6.5, 18.5 | the sun cycles only through these hours |
| `cycleSpeed` | 0.6 | sun speed, hours per minute |
| `rain` | 0.12 | chance a scene is rainy |

The same mode runs in any browser: open the app with `?saver=1` (press F11 / ⌃⌘F for full screen).

## Known macOS issues

- The build is ad-hoc signed, not notarised. A copy you build yourself installs normally; a copy downloaded from elsewhere needs **System Settings → Privacy & Security → Open Anyway** the first time.
- Third-party screensavers run inside Apple's `legacyScreenSaver` host, which has had problems with web views since macOS 14 (Sonoma): content that stays black, the host not quitting after you wake the Mac, and reports that WebKit content vanishes after a few seconds on macOS 26.4. The saver quits its host when the system announces the screensaver is stopping to work around the second one; the others are Apple's to fix. If it shows black on your macOS version, run the same playlist in a browser with `?saver=1` instead.

## Start-up

By default, the screensaver shows a wheat field while it prepares the rainforest. It switches to the rainforest as soon as it is ready, then follows the playlist order. The current scene stays visible while the next forest loads. For a forest-only playlist, the screensaver shows loading progress until the first forest is ready.

## If it shows a black screen

If a forest has to grow before it can be shown, the black screen shows what it's doing: "Forest · growing Kapok (3/14)…". The bottom-left corner shows what the screensaver itself sees until the first scene is up, and any errors after that.

- **No text at all, even after a minute:** the web view isn't running. Open Console.app, start the screensaver, and search for `ForestSaver`.
- **Text in the corner:** that's the cause (a load error, "WebGL2 NOT available", a script error). Copy it.
- **Live debugging:** in Safari turn on Settings ▸ Advanced ▸ "Show features for web developers", start the screensaver preview, then Safari ▸ Develop ▸ (this Mac) ▸ the Forest page gives a full Web Inspector with console and network.

