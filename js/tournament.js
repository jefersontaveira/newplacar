/**
 * js/tournament.js
 * Regras dos jogos:
 * 1) Todos contra Todos (Round-Robin com ordem sorteada)
 * 2) Rei da Quadra com "A Volta" (vencedor fica; ao ganhar 2 seguidas, sai, espera 1 jogo fora e volta)
 */

window.PlacarApp = window.PlacarApp || {};

(function (App) {
  const { getState, saveState, uid, showToast } = App.Storage;

  /**
   * Cria o objeto de partida ativa.
   * @param {string} teamAId
   * @param {string} teamBId
   * @param {number} matchNumber
   * @param {number} targetPoints
   * @returns {Object}
   */
  function buildCurrentMatch(teamAId, teamBId, matchNumber, targetPoints) {
    return {
      id: uid('match'),
      matchNumber,
      teamAId,
      teamBId,
      scoreA: 0,
      scoreB: 0,
      targetPoints,
      playerPoints: {},
      pointHistory: []
    };
  }

  /**
   * Sorteia os jogos/fila com as equipes já sorteadas (sem iniciar a tela cheia ainda).
   */
  function drawGames() {
    const state = getState();
    if (!state.teams || state.teams.length < 2) {
      showToast('Sorteie pelo menos 2 equipes primeiro.');
      return;
    }

    const selMode = document.getElementById('selectGameMode');
    if (selMode && selMode.value) {
      state.settings.gameMode = selMode.value;
    }
    const inpTarget = document.getElementById('inputDefaultTarget');
    if (inpTarget && inpTarget.value) {
      state.settings.defaultTargetPoints = Math.max(1, Math.min(99, parseInt(inpTarget.value, 10) || 12));
    }

    const mode = state.settings.gameMode || 'round_robin';
    const targetPoints = parseInt(state.settings.defaultTargetPoints, 10) || 12;

    // Mantém estatísticas acumuladas do dia nas equipes; apenas garante campos numéricos
    state.teams.forEach((t) => {
      t.played = t.played || 0;
      t.wins = t.wins || 0;
      t.losses = t.losses || 0;
      t.pointsFor = t.pointsFor || 0;
      t.pointsAgainst = t.pointsAgainst || 0;
    });

    const previousFinished = (state.tournament?.matches || []).filter((m) => m.status === 'finished');
    const baseMatchNumber = previousFinished.length;

    const streaks = {};
    state.teams.forEach((t) => {
      streaks[t.id] = 0;
    });

    state.tournament = {
      active: true,
      gamesDrawn: true,
      started: false,
      mode,
      matches: [...previousFinished],
      queue: [],
      waitingReturn: null,
      streaks,
      matchCounter: baseMatchNumber + 1
    };

    if (mode === 'round_robin') {
      const pairs = [];
      for (let i = 0; i < state.teams.length; i++) {
        for (let j = i + 1; j < state.teams.length; j++) {
          pairs.push({
            id: uid('rr'),
            teamAId: state.teams[i].id,
            teamBId: state.teams[j].id,
            status: 'pending'
          });
        }
      }
      const shuffledPairs = App.Teams.shuffle(pairs);
      shuffledPairs.forEach((p, idx) => {
        p.matchNumber = baseMatchNumber + idx + 1;
      });
      state.tournament.matches = [...previousFinished, ...shuffledPairs];

      const first = shuffledPairs[0];
      first.status = 'active';
      state.currentMatch = buildCurrentMatch(first.teamAId, first.teamBId, first.matchNumber, targetPoints);
    } else {
      const shuffledIds = App.Teams.shuffle(state.teams.map((t) => t.id));
      const teamAId = shuffledIds[0];
      const teamBId = shuffledIds[1];
      state.tournament.queue = shuffledIds.slice(2);
      state.currentMatch = buildCurrentMatch(teamAId, teamBId, baseMatchNumber + 1, targetPoints);
    }

    state.dayActive = true;
    if (!state.dayStartedAt) state.dayStartedAt = Date.now();
    saveState();
    if (App.updateDayToggleButton) App.updateDayToggleButton();
    if (App.Teams) App.Teams.renderSetupSummary();
    if (App.Scoreboard) App.Scoreboard.render();
    if (App.Ranking) App.Ranking.render();
    showToast('Jogos sorteados! Clique em "Iniciar Jogos".');
  }

  /**
   * Contagem regressiva de 3 segundos no meio da tela e abertura do Placar em Tela Cheia.
   */
  function launchGamesWithCountdown() {
    const state = getState();
    if (state.tournament?.started && state.currentMatch) {
      App.Storage.showConfirmModal({
        badge: 'EM ANDAMENTO',
        title: 'O jogo já está em andamento!',
        message: 'Já existe uma partida rolando no momento. Deseja voltar para o placar?',
        okText: 'Ir para o Placar',
        onConfirm: () => {
          if (App.navigateTo) App.navigateTo('scoreboard');
          if (App.Scoreboard) {
            App.Scoreboard.render();
            if (App.Scoreboard.openFullscreen) {
              App.Scoreboard.openFullscreen();
            }
          }
        }
      });
      return;
    }

    if (!state.currentMatch) {
      drawGames();
    }
    if (!getState().currentMatch) return;

    getState().tournament.started = true;
    saveState();

    const overlay = document.getElementById('countdownOverlay');
    const numEl = document.getElementById('countdownNumber');
    if (!overlay || !numEl) {
      if (App.navigateTo) App.navigateTo('scoreboard');
      if (App.Scoreboard && App.Scoreboard.openFullscreen) App.Scoreboard.openFullscreen();
      return;
    }

    let count = 3;
    numEl.textContent = String(count);
    overlay.hidden = false;

    const timer = setInterval(() => {
      count -= 1;
      if (count > 0) {
        numEl.textContent = String(count);
      } else {
        clearInterval(timer);
        overlay.hidden = true;
        if (App.navigateTo) App.navigateTo('scoreboard');
        if (App.Scoreboard) {
          App.Scoreboard.render();
          if (App.Scoreboard.openFullscreen) {
            App.Scoreboard.openFullscreen();
          }
        }
      }
    }, 1000);
  }

  function startTournament() {
    drawGames();
    launchGamesWithCountdown();
  }

  /**
   * Finaliza a partida atual, atualiza estatísticas e prepara a próxima partida.
   * @returns {Object} Resumo para exibição no modal
   */
  function completeCurrentMatch() {
    const state = getState();
    const match = state.currentMatch;
    if (!match) return null;

    if (match.scoreA === match.scoreB) {
      showToast('O placar está empatado! Desempate antes de finalizar.');
      return null;
    }

    const winnerSide = match.scoreA > match.scoreB ? 'A' : 'B';
    const winnerId = winnerSide === 'A' ? match.teamAId : match.teamBId;
    const loserId = winnerSide === 'A' ? match.teamBId : match.teamAId;

    const winnerTeam = state.teams.find((t) => t.id === winnerId);
    const loserTeam = state.teams.find((t) => t.id === loserId);

    // Atualiza estatísticas das equipes
    if (winnerTeam) {
      winnerTeam.played += 1;
      winnerTeam.wins += 1;
      winnerTeam.pointsFor += winnerSide === 'A' ? match.scoreA : match.scoreB;
      winnerTeam.pointsAgainst += winnerSide === 'A' ? match.scoreB : match.scoreA;
    }
    if (loserTeam) {
      loserTeam.played += 1;
      loserTeam.losses += 1;
      loserTeam.pointsFor += winnerSide === 'A' ? match.scoreB : match.scoreA;
      loserTeam.pointsAgainst += winnerSide === 'A' ? match.scoreA : match.scoreB;
    }

    // Atualiza vitórias individuais dos atletas da equipe vencedora
    if (winnerTeam) {
      winnerTeam.playerIds.forEach((pid) => {
        const ath = state.athletes.find((a) => a.id === pid);
        if (ath) {
          ath.winsToday = (ath.winsToday || 0) + 1;
          ath.totalWins = (ath.totalWins || 0) + 1;
        }
      });
    }

    const finishedRecord = {
      id: match.id,
      matchNumber: match.matchNumber,
      teamAId: match.teamAId,
      teamBId: match.teamBId,
      scoreA: match.scoreA,
      scoreB: match.scoreB,
      winnerId,
      status: 'finished'
    };

    const nextTarget = parseInt(state.settings.defaultTargetPoints, 10) || 12;
    let nextInfoText = '';
    let nextMatch = null;

    if (state.tournament.mode === 'round_robin') {
      const slot = state.tournament.matches.find((m) => m.matchNumber === match.matchNumber);
      if (slot) {
        Object.assign(slot, finishedRecord);
      } else {
        state.tournament.matches.push(finishedRecord);
      }

      const pending = state.tournament.matches.find((m) => m.status === 'pending');
      if (pending) {
        pending.status = 'active';
        nextMatch = buildCurrentMatch(pending.teamAId, pending.teamBId, pending.matchNumber, nextTarget);
        const nA = state.teams.find((t) => t.id === pending.teamAId)?.name || 'Equipe A';
        const nB = state.teams.find((t) => t.id === pending.teamBId)?.name || 'Equipe B';
        nextInfoText = `Próximo jogo (#${pending.matchNumber}): ${nA} × ${nB}`;
      } else {
        state.tournament.active = false;
        state.tournament.gamesDrawn = false;
        state.tournament.started = false;
        nextInfoText = 'Rodada concluída! O ranking foi mantido e você pode sortear novos jogos ou finalizar o dia.';
      }
    } else {
      // Rei da Quadra com "A Volta"
      state.tournament.matches.push(finishedRecord);
      const nextNum = match.matchNumber + 1;
      state.tournament.matchCounter = nextNum;

      if (state.teams.length === 2) {
        nextMatch = buildCurrentMatch(winnerId, loserId, nextNum, nextTarget);
        nextInfoText = `Próximo jogo (#${nextNum}): revanche imediata.`;
      } else {
        const streaks = state.tournament.streaks || {};
        streaks[winnerId] = (streaks[winnerId] || 0) + 1;
        streaks[loserId] = 0;

        // Perdedor vai para o final da fila
        state.tournament.queue.push(loserId);

        const returning = state.tournament.waitingReturn;

        if (returning && returning.teamId) {
          // A equipe que estava em "A Volta" já esperou 1 partida fora e agora retorna!
          const returningId = returning.teamId;
          state.tournament.waitingReturn = null;
          nextMatch = buildCurrentMatch(winnerId, returningId, nextNum, nextTarget);
          const retName = state.teams.find((t) => t.id === returningId)?.name || 'Equipe';
          nextInfoText = `🔄 A VOLTA! ${retName} retornou após 1 jogo fora para enfrentar ${winnerTeam?.name}.`;
        } else if (streaks[winnerId] >= 2) {
          // Venceu 2 seguidas: sai para esperar 1 partida fora ("A Volta")
          streaks[winnerId] = 0;
          state.tournament.waitingReturn = { teamId: winnerId };
          const nextAId = state.tournament.queue.shift();
          const nextBId = state.tournament.queue.shift();
          nextMatch = buildCurrentMatch(nextAId, nextBId, nextNum, nextTarget);
          const nA = state.teams.find((t) => t.id === nextAId)?.name || 'Equipe A';
          const nB = state.teams.find((t) => t.id === nextBId)?.name || 'Equipe B';
          nextInfoText = `🔥 2 vitórias seguidas! ${winnerTeam?.name} entrou em "A Volta" (espera 1 jogo). Próximo: ${nA} × ${nB}.`;
        } else {
          // Venceu 1 vez: fica na quadra e enfrenta o primeiro da fila
          const nextBId = state.tournament.queue.shift();
          nextMatch = buildCurrentMatch(winnerId, nextBId, nextNum, nextTarget);
          const nB = state.teams.find((t) => t.id === nextBId)?.name || 'Desafiante';
          nextInfoText = `${winnerTeam?.name} fica na quadra! Próximo desafiante: ${nB}.`;
        }
      }
    }

    state.currentMatch = nextMatch;
    saveState();

    return {
      winnerName: winnerTeam ? winnerTeam.name : 'Equipe Vencedora',
      finalScore: `${match.scoreA} × ${match.scoreB}`,
      nextInfoText,
      hasNextMatch: Boolean(nextMatch)
    };
  }

  App.Tournament = {
    drawGames,
    launchGamesWithCountdown,
    startTournament,
    completeCurrentMatch
  };
})(window.PlacarApp);
