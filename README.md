# Lantern Deep

*The dark remembers what you take.*

**[Play it now](https://lantern-deep-six.vercel.app)**: free, in your browser, on a computer or phone.

Something huge is waking up under your village. Take your lantern down into the caves, find what you need to shut it in, and get back out before the dark gets you. It's a bit goofy and a bit scary.

Made with plain JavaScript on an HTML5 canvas: no libraries, no art files, no build step.

## How to win

1. Find the three Lamp Pieces (follow the gold arrow).
2. Ride a mine lift home to keep each one.
3. Take all three to the Big Door at the bottom of the Flooded Ruins and shut it.

## Run

Open `index.html` in a browser.

- `?seed=123` replays a particular cave.
- `?daily` uses the same cave for everyone on a given day.

## Controls

| Action | Desktop | Phone |
|---|---|---|
| Move | WASD or arrows | Drag the lower left |
| Use, shake off a leech | E or Space | Use |
| Lantern brightness | F | Light |
| Flare | Q | Flare |
| Use a relic | 1-8 or click | Tap the relic |
| Combine relics | C or click | Tap the combination |
| Pause | Esc | Pause button |

## Saved data

Progress and settings are kept in the browser's local storage, separately for each web address.

## Debug mode

Press the backtick key, then F1 refill, F2 add Marks, F3 reveal map, F4 change layer,
F5 spawn a death echo, F6 invincibility.

## Release

Commit as `ss2378580-cmd` (set in this repository's git config) and push to `main`.
