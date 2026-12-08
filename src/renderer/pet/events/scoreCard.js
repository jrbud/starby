// SCORE CARD for the endless games (volleyball, pong, memory, runner): your score this game + your best ever,
// top middle of the screen. Same card art, font and yellow as the starbits count card
// (.volley-score in ../pet.css). Your best comes from the lifetime stats (statsStore
// games[name].best); a new one is saved at the end through the 'game-score' log entry, which
// ../behaviors/stats.js reports to the main process.
//
//   const card = createScoreCard('pong');
//   card.start(ctx)           at the game's start: shows the card at 0, loads your best
//   card.set(n)               the score changed (pops the number)
//   card.isNewBest()          beat your best this game? (for his "new high score!" line)
//   card.end(ctx, played)     at the game's stop: saves the score (if it got past "GO!"),
//                             leaves the card up a moment, then slides it away
export function createScoreCard(game) {
  let el = null;
  let best = 0; // your high score before this game
  let score = 0;
  let gen = 0; // which game the card is showing (so an old hide timer can't hide a new game's card)

  function draw(pulse = false) {
    if (!el) return;
    const countEl = el.querySelector('.volley-score-count');
    countEl.textContent = String(score);
    const newBest = score > best && score > 0;
    el.querySelector('.volley-score-best').textContent = newBest ? 'new best!' : `best ${best}`;
    el.classList.toggle('new-best', newBest);
    if (pulse) { countEl.classList.remove('pulse'); void countEl.offsetWidth; countEl.classList.add('pulse'); }
  }

  return {
    start(ctx) {
      gen++;
      score = 0;
      best = 0;
      if (!el) {
        el = document.createElement('div');
        el.className = 'volley-score';
        el.innerHTML = '<span class="volley-score-label">score</span><span class="volley-score-count">0</span>'
          + '<span class="volley-score-best"></span>';
      }
      if (!el.parentNode) ctx.stage.appendChild(el);
      const a = ctx.area ? ctx.area() : { left: 0, top: 0, right: ctx.stageWidth() };
      Object.assign(el.style, { left: `${(a.left + a.right) / 2}px`, top: `${a.top + 14}px` });
      ctx.api?.getStats?.().then((s) => { best = s?.games?.[game]?.best || 0; draw(); }).catch(() => {});
      draw();
      el.classList.add('visible');
    },
    set(n) {
      score = n;
      draw(true);
    },
    isNewBest: () => score > best && score > 0,
    end(ctx, played) {
      if (played) ctx.log('game-score', { game, score }); // → high score (behaviors/stats.js)
      const mine = gen;
      setTimeout(() => { if (gen === mine && el) el.classList.remove('visible'); }, 2500);
    },
  };
}
