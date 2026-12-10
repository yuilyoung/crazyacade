// Re-deliver real server packets, unchanged and in order, in one browser task.
// This reproduces queued WebSocket deliveries without changing the simulation.
(() => {
  const nativeWebSocket = window.WebSocket;
  const getById = document.getElementById.bind(document);
  let sample = null, latest = null;
  document.getElementById = function (id) {
    if (sample?.delivering) {
      if (id === 'roster') sample.rosters++;
      if (id === 'event-feed') sample.feeds++;
    }
    return getById(id);
  };
  function cellsMatch() {
    const rows = getById('roster').children;
    return rows.length === latest.players.length && latest.players.every((player, i) =>
      rows[i].dataset.playerId === player.id && rows[i].dataset.cell === `${player.x},${player.y}`);
  }
  window.WebSocket = class extends nativeWebSocket {
    constructor(...args) {
      super(...args);
      this.addEventListener('message', event => {
        const packet = JSON.parse(event.data);
        if (packet.type !== 'state') return;
        if (sample?.awaitingFrame) {
          event.stopImmediatePropagation();
          sample.remainder.push(event);
          return;
        }
        if (!sample || sample.delivering) { latest = packet; return; }
        event.stopImmediatePropagation();
        const run = sample;
        run.messages.push(event);
        if (run.messages.length < run.size) return;
        run.delivering = true;
        const started = performance.now();
        for (const message of run.messages) {
          this.dispatchEvent(new MessageEvent('message', { data: message.data, origin: message.origin }));
        }
        const result = { packets: run.size, receiveMs: performance.now() - started,
          rostersDuringDelivery: run.rosters, eventReads: run.feeds };
        run.awaitingFrame = true;
        if (run.openMenu) getById('settings-open').click();
        result.rostersAfterAction = run.rosters;
        result.menuCellsCurrent = run.openMenu && getById('settings-dialog').open && cellsMatch();
        requestAnimationFrame(() => {
          result.rostersAfterPaint = run.rosters;
          result.cellsCurrent = cellsMatch();
          sample = null;
          for (const message of run.remainder) {
            this.dispatchEvent(new MessageEvent('message', { data: message.data, origin: message.origin }));
          }
          run.resolve(result);
        });
      });
    }
  };
  window.measureHudBurst = (size, openMenu = false) => new Promise(resolve => {
    sample = { size, openMenu, resolve, messages: [], remainder: [], delivering: false, rosters: 0, feeds: 0 };
  });
})();
