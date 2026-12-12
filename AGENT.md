# Agent Guide

## Project

- This is a static A-Frame VR game with no build step or package manager.
- `index.html` contains the scene markup; `game.js` contains gameplay and input logic.
- A-Frame is loaded from its CDN before `game.js`.

## Changes

- Keep gameplay code in `game.js` and scene structure in `index.html`.
- Preserve support for desktop controls and Meta Quest VR controls.
- The GitHub Pages workflow publishes only `index.html` and `game.js`.

## Verification

- Check JavaScript syntax with `node --check game.js`.
- Test desktop play from a local HTTP server; test VR on a compatible headset over localhost or HTTPS.
