# FLAPPY MODI

A chaotic 2D retro arcade flying game inspired by Flappy Bird, built with HTML5 Canvas, JavaScript, CSS3, and Vite.

## Features

- Side-scrolling arcade gameplay (`Space`, `ArrowUp`, `W`, mouse click, or screen tap)
- Animated Modi character with velocity tilt, squash-and-stretch flap impulse, and comic fart clouds
- Multiple transparent cutout obstacle variations alternating top & bottom
- Difficulty modes (`Easy`, `Normal`, `Pro`) with gradual speed and gap scaling
- Local persistent best score, settings, and top-10 leaderboard (`localStorage`)
- Visible Mute/Unmute buttons on both Start Screen and Gameplay HUD, plus independent volume controls
- Cinematic game-over sequence (`death.mp3` -> `death-video.mp4` popup modal -> `GAME OVER` screen -> `RESTART`)
- Fullscreen mode and pause (`P` / `Esc`)

## Run Locally

```bash
npm install
npm run dev
```

## Build for Production

```bash
npm run build
npm run preview
```

## Project Structure

```text
public/assets/
  backgrounds/   # sky, clouds, parliament, ground
  characters/    # character sprites and obstacle cutouts
  sound/         # background.mp3, death.mp3
  sounds/        # arcade SFX assets
  video/         # death-video.mp4
scripts/         # asset generation & extraction helper scripts
src/
  audio.js       # audio & playback lifecycle manager
  engine.js      # HTML5 Canvas game engine & physics
  main.js        # UI, dialogs, video modal, controls
  storage.js     # localStorage persistence
  style.css      # retro arcade styling
```

## Note on Media Assets

Before publishing a repository publicly, ensure you have permission/licensing for any third-party audio, video, or photo assets you include under `public/assets/`.
