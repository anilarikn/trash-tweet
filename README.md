# Trash Tweet 🔥

> Don't argue. Just burn it.

Trash Tweet is an open-source Chrome extension for X (Twitter). It adds a small flame button to every post. Click it and the post burns, gets shredded or is blown up. Then Trash Tweet hides the post, mutes its author or blocks its author, whichever you chose.

No account, no server, no tracking. Everything runs in your browser.

## Features

- **Three effects**
  - 🔥 **Fire:** a GPU (WebGL2) burn with scorch marks, glowing edges, flames, smoke and embers.
  - ✂️ **Shredder:** the post is pulled through a shredder and falls apart in strips.
  - 💣 **Bomb:** a bomb is thrown at the post and explodes in the middle of it.
- **Then:** *Hide* (default), *Mute* or *Block* the author.
- **Three ways to use it:**
  - Click the flame.
  - Right-click the flame to pick an effect and an action for one post.
  - <kbd>Alt</kbd>+click anywhere on a post.
- **Safe block and mute:**
  - Trash Tweet uses X's own menu and confirmation, only after you click.
  - It checks that the menu item names the post's exact author.
  - It confirms that X actually applied the action. If X didn't, the post comes back and you get a clear message.
- **Simple popup:** pick an effect and an action. Speed, intensity, sound, confirmation and "ask every time" are under *More settings*.
- **English and Turkish.**
- **Accessible:** respects `prefers-reduced-motion`. Sound is optional and off by default.

## Install

### From source

```bash
git clone https://github.com/anilarikn/trash-tweet.git
cd trash-tweet
npm install
npm run build
```

Then load it in Chrome:

1. Open `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and select the `dist/` folder.
4. Open [x.com](https://x.com). Every post now has a flame button.

After pulling new changes, run `npm run build` again. Then click the reload icon on the Trash Tweet card in `chrome://extensions`.

## Privacy

- The only permission is `storage`, used for your settings, statistics and the list of hidden post IDs.
- No network requests, analytics or remote code.
- Trash Tweet never reads your X session, tokens or private API. It clicks the same menu items you would.
- The effects never read the post's pixels. The fire is drawn on top of the post, and the shredder and the bomb animate copies of the post's DOM.

## Development

Requires Node.js 20+.

| Command | What it does |
| --- | --- |
| `npm run dev` | Opens the **playground**: a mock X timeline with the real extension code and a simulated X menu. No X account needed. |
| `npm run dev:ext` | Rebuilds `dist/` on every change. |
| `npm run build` | Type-checks and builds the extension into `dist/`. |
| `npm test` | Runs the test suite (Vitest + jsdom). |
| `npm run icons` | Regenerates the PNG icons from `assets/icon.svg` (needs `rsvg-convert`). |

### Project layout

```
src/
  content/   Runs on x.com: wiring (app.ts) and the click → effect → action flow (controller.ts)
  effects/   playEffect() plus fire/, shredder.ts, bomb.ts and sound.ts
  x/         Everything that knows about X's page: selectors, button injection,
             native block/mute, in-page menu and toasts
  popup/     The toolbar popup
  shared/    Settings storage, i18n, icon
public/      manifest.json, translations (_locales), icons, content.css
playground/  Mock X timeline for development
tests/       Vitest suites
```

All knowledge of X's page structure is in `src/x/`. If X changes its markup, that is the only place to fix.

### How the effects work

- **Fire.** When a post is clicked, a burn map is computed once: how long the fire takes to reach each point, starting from the click. A WebGL2 shader turns that map into scorch, char, glowing edges and a hole filled with the page background. Embers and ash are particles. If WebGL2 is not available, a Canvas 2D fallback runs instead.
- **Shredder and bomb.** The post's DOM is cloned and each copy is cut with `clip-path`, so the pieces look exactly like the post. A 2D canvas draws the shredder, the bomb, sparks and smoke on top.
- **All effects** share one contract (`src/effects/handle.ts`). When the effect finishes, the post is invisible and everything temporary has been removed. Cancelling leaves the post as it was.

## Limitations

- X changes its page often. If a selector stops matching, block and mute fail safely: the post comes back and an error is shown. Please [open an issue](https://github.com/anilarikn/trash-tweet/issues) if that happens.
- Hiding is local to your browser. The post is only hidden for you, on this device.

## Contributing

Issues and pull requests are welcome. Before opening a PR, please run:

```bash
npm test && npm run build
```

## License

[MIT](LICENSE)
