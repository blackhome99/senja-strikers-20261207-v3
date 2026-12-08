# Senja Strikers v3 — Dossier

## Game
Senja Strikers v3 — Merapi FC (home, orange) vs Samudra FC (away, blue), 5v5, 2-minute
sunset derby at Stadion Senja. A rebuild from the v2 feedback: the user said v2 looked
like GTA, not real, and carried too little information — so v3 is drawn to look as
realistic as a 2D canvas game can, and it shows far more on screen.

## Realism (new in v3)
- Striped mowing bands (alternating light/dark natural greens) with a faint mowing
  texture and white lines that read as painted markings.
- Players drawn as small footballers, not dots: shirt in team colour with a visible
  number, shorts, skin-tone head, arms and running legs, and a soft shadow beneath
  each player. The goalkeeper wears a clearly different colour (yellow home, pink away).
- White ball with a soft shadow and a dark seam dot.
- Sunset sky gradient (purple → pink → orange) with the sun low on the horizon,
  floodlight poles with glow, and long soft shadows falling away from the sun.
- Stands filled with many small distinct spectator figures in varied colours.
- Ad boards around the pitch with readable sponsor-style text.

## Info on screen (new in v3)
- Broadcast score bug: team names, score, match clock and half, always visible.
- Player names and numbers above the ball carrier and nearby players.
- Bottom info bar: competition name, venue, half, live stats (shots, shots on target,
  possession), last goal scorer with the match time, and the full controls hint.
- Goal events name the scorer and the match time, on the banner and in the info bar.
- Final minutes: MENIT AKHIR banner, clock pulsing red, BUTUH GOL / TAHAN SKOR, +8% speed.

## Gameplay
- Organized AI attack: the carrier dribbles at goal, passes when pressed, shoots when
  close; wingers run into space, the striker takes the far post.
- Two-man pressing defense that cuts the carrier's lane to goal; the rest hold formation.
- Goalkeeper holds the shot interception line and parries hard shots.
- Teammates open space and run forward; Space passes to the most open / most advanced mate.
- Accurate shooting: aim line to the mouse point (click) or the far post (X).
- Goal celebration: GOOOL banner, 170 confetti pieces, jumping crowd.
- Controls: WASD / arrows move, Space pass, X shoot, click shoot-to-point, Shift sprint,
  P pause, R restart.

## Verification
Headless harness (Node, no browser): kickoff 0-0 → play with goals → second goal with
celebration → full-time with result and stats. Screenshots are renders of the real game
states at those moments (1280x720 JPEG). main.ts copies game/ and screenshots/
byte-identically to the output directory and writes dossier.json (makefun/dossier/v1).
