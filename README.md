<h1 align="center">CHAOS ARENA</h1>
<p align="center"><b>Survive the chaos. Master the arena.</b><br>
A knockback brawler for 2 to 8 friends that runs in the browser, where the arena is the deadliest player.</p>

![Title screen above a floating weather station at dusk](docs/title.jpg)

In most party brawlers you pick up a weapon. Here **you take over the map**. Hijack the station, point at the platform your friends are standing on, and drop it, fling it or set it on fire. Open the page, send the link, play.

## Take over the station

![Aiming an Override at the North deck](docs/override.jpg)

Terminals appear around the arena. Hold one for a second and a half without being hit, and the station is yours for one order:

- **Drop** cracks the platform and sends it into the storm.
- **Fling** kicks everyone on it into the air. Jump at the right moment to dodge.
- **Burn** turns the floor red hot for everyone except you.

The platform glows in your colour first, so your friends know exactly who to blame.

## An arena that fights back

Five events: platforms break away, floors burn, meteors fall, the whole station **tilts**, and **gravity** lets go. Meteors leave rocks behind, and you can hit them at people. Raise a Shield and the rock goes back to its sender.

| Hailfire: leave the circles | Overheat: get off the floor |
| --- | --- |
| ![Fighters around a meteor warning on the Core](docs/hailfire.jpg) | ![The Core covered in burning metal](docs/overheat.jpg) |

The match starts at dusk and ends inside the storm. The clouds climb, the rain arrives and the light goes cold as time runs out.

![Rain and low gravity late in a match](docs/storm.jpg)

WARDEN, the station's safety computer, watches all of it and has opinions about you by name. The last knockout is replayed on its security camera.

![Slow-motion replay of the final knockout](docs/replay.jpg)

## How a match plays

**The Scramble.** Unlimited respawns. A knockout scores 2, knocking out the crowned leader scores 3, an assist scores 1, and slipping on your own costs 1.

**The Final Stand.** Your score becomes lives, the outer platforms fall for good, and the last one standing wins. Lose your last life and you become a ghost who can fly, spectate and drop small hazards on the living.

| Move | Default | What it does |
| --- | --- | --- |
| Jab | Tap left click | Fast hit; interrupts a charge |
| Charged Pulse | Hold left click | Big launch; breaks a Shield |
| Dash | Left Shift | Attack, escape or save yourself |
| Shield | Right click | Blocks Jab and Shockwave, but never the arena |
| Shockwave | E | Pushes everyone around you |
| Override | Q | Commands the platform you are looking at |

Jab beats Pulse, Pulse beats Shield, Shield beats Jab. Every key can be changed.

## The fighters

**Jugni**, a courier who narrates her own stunts. **Bhaari**, a crane operator who apologises after every hit. **Dr. Phuse**, a scientist delighted by each disaster. **CH-41**, a tea robot nobody told to go home. They look different and play exactly the same, so every match is fair.

![Lobby with eight players](docs/lobby.jpg)

## Under the hood

- **One rulebook.** The same TypeScript game rules run on the server and in the browser.
- **Fair hits.** The server decides every hit, launch and fall. Your own movement is predicted locally, so controls respond at once.
- **Light.** The whole game is under 1 MB. A player uses about 15 KB per second.
- **Stays together.** Lose your connection and you have 60 seconds to return with your score. If the host leaves, someone else takes over.
- **All original.** Arena, characters and effects are built in code with Three.js, and every sound is synthesised live.

```
src/shared   game rules, bots and rooms
src/server   private rooms over WebSockets
src/client   3D view, controls, sound and interface
test         full bot matches and a live network test
```

## Status

Playable now: Chaos Royale, Overrides, five arena events, hittable rocks, private rooms, bots, ghosts, final replay. Next: Team Mayhem (4v4), final character art, more events.

<details><summary>Run it yourself</summary>

Needs Node.js 20 or newer.

```
npm install
npm run build
npm start
```

Open http://localhost:3000. On Windows you can double-click `play.bat`. `npm test` runs every check. `render.yaml` holds the settings for hosting on Render.

</details>
