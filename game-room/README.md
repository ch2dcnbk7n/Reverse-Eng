# Game Room

One website with several games. The home page lists the games; each one lives
at its own address (`/phase-ten/`, `/skip-bo/`) with its own server at
`/api/<game>/` and its own saved games.

The games are not copied into this folder. At build time `scripts/build.mjs`
reads each game's own folder (`../phase-ten`, `../skip-bo`) and writes the
combined site to `dist/`. The game folders are only read, never changed, and
their own sites keep working as before.

## Adding a game

A game can join if its folder is laid out like Phase Ten and Skip-Bo:
`public/` (with `index.html`, `web.js` calling ``fetch(`/api/${path}`)``),
and `server/handler.js` exporting `createHandler(store)`.

Add an entry to `games.json`:

```json
{
  "slug": "new-game",
  "name": "New Game",
  "folder": "../new-game",
  "store": "new-game-games",
  "blurb": "One line about how to win.",
  "players": "2–4 players",
  "color": "#2f9e6e"
}
```

`slug` is the game's address on the site. `store` is where its games are
saved; give each game its own. The home page, the game's server and the tests
pick it up automatically. If the build can't adapt a game's files, it stops
and says which file.

## Commands

```sh
npm install
npm run build   # writes dist/ and netlify/functions/
npm test        # builds, then checks every game, its server and its own tests
npm run dev     # http://localhost:8888
```

## Deploy to Netlify

Create a new Netlify project from this repository with the **base directory**
set to `game-room`. The build settings come from `netlify.toml`. The build
needs the whole repository, because it reads the game folders next to this one.
