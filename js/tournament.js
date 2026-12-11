/**
 * js/tournament.js
 * Regras dos jogos:
 * 1) Todos contra Todos (Round-Robin com ordem sorteada)
 * 2) Rei da Quadra com "A Volta" (vencedor fica; ao ganhar 2 seguidas, sai, espera 1 jogo fora e volta)
 * 3) Equipes Embaralhadas (equipes sorteadas inicialmente e reembaralhadas a cada jogo sem repetir duplas/parceiros)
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
   * Chave canônica para um par de atletas na mesma equipe.
   * @param {string} idA
   * @param {string} idB
   * @returns {string}
   */
  function pairKey(idA, idB) {
    return idA < idB ? `${idA}|${idB}` : `${idB}|${idA}`;
  }

  /**
   * Retorna os nomes dos atletas de uma equipe separados por " / ".
   * @param {Object} state
   * @param {Object|null} team
   * @returns {string}
   */
  function getTeamPlayersLabel(state, team) {
    if (!team || !team.playerIds || team.playerIds.length === 0) {
      return team?.name || 'Equipe';
    }
    return team.playerIds
      .map((pid) => state.athletes.find((a) => a.id === pid)?.name || 'Atleta')
      .join(' / ');
  }

  /**
   * Registra participação e pares de parceiros no histórico do modo Equipes Embaralhadas.
   * @param {Object} shuffleStats
   * @param {string[]} playerIdsA
   * @param {string[]} playerIdsB
   * @param {number} matchNumber
   */
  function recordShuffleMatchPlayers(shuffleStats, playerIdsA, playerIdsB, matchNumber) {
    if (!shuffleStats) return;
    const { playCounts, lastPlayedMatch, partnerCounts } = shuffleStats;

    [playerIdsA, playerIdsB].forEach((group) => {
      group.forEach((pid) => {
        playCounts[pid] = (playCounts[pid] || 0) + 1;
        lastPlayedMatch[pid] = matchNumber;
      });
      for (let i = 0; i < group.length; i++) {
        for (let j = i + 1; j < group.length; j++) {
          const key = pairKey(group[i], group[j]);
          partnerCounts[key] = (partnerCounts[key] || 0) + 1;
        }
      }
    });
  }

  /**
   * Calcula a pontuação de repetição de parceiros de uma divisão (quanto menor, melhor).
   * @param {string[]} teamAIds
   * @param {string[]} teamBIds
   * @param {Object} partnerCounts
   * @returns {{ maxPair: number, totalRepeat: number }}
   */
  function scoreTeamSplit(teamAIds, teamBIds, partnerCounts) {
    let maxPair = 0;
    let totalRepeat = 0;

    [teamAIds, teamBIds].forEach((group) => {
      for (let i = 0; i < group.length; i++) {
        for (let j = i + 1; j < group.length; j++) {
          const count = partnerCounts[pairKey(group[i], group[j])] || 0;
          if (count > maxPair) maxPair = count;
          totalRepeat += count;
        }
      }
    });

    return { maxPair, totalRepeat };
  }

  /**
   * Gera todas as combinações de k índices dentro de [0..n-1].
   * @param {number} n
   * @param {number} k
   * @returns {number[][]}
   */
  function getIndexCombinations(n, k) {
    const result = [];
    const current = [];
    function backtrack(start) {
      if (current.length === k) {
        result.push([...current]);
        return;
      }
      for (let i = start; i <= n - (k - current.length); i++) {
        current.push(i);
        backtrack(i + 1);
        current.pop();
      }
    }
    backtrack(0);
    return result;
  }

  /**
   * Monta as próximas 2 equipes embaralhadas para duplas, trios ou quartetos,
   * priorizando quem jogou menos / descansou mais e evitando repetir parceiros.
   * @param {Object} state
   * @param {number} nextMatchNumber
   * @returns {{ teamA: Object, teamB: Object }}
   */
  function buildOptimalShuffledTeams(state, nextMatchNumber, customStats = null) {
    let athletes = App.Athletes ? App.Athletes.getSelectedAthletes() : [];
    if (!athletes || athletes.length < 2) {
      const fallbackIds = new Set();
      (state.teams || []).forEach((t) => (t.playerIds || []).forEach((pid) => fallbackIds.add(pid)));
      athletes = Array.from(fallbackIds).map((id) => ({ id }));
    }

    const teamSize = Math.max(2, Math.min(4, parseInt(state.settings.teamSize, 10) || 2));
    const stats = customStats || state.tournament.shuffleStats || {
      playCounts: {},
      lastPlayedMatch: {},
      partnerCounts: {}
    };
    if (!customStats) {
      state.tournament.shuffleStats = stats;
    }

    athletes.forEach((a) => {
      if (stats.playCounts[a.id] === undefined) stats.playCounts[a.id] = 0;
      if (stats.lastPlayedMatch[a.id] === undefined) stats.lastPlayedMatch[a.id] = 0;
    });

    // Ordena por menor número de jogos, depois quem está há mais tempo sem jogar, com desempate aleatório
    const sorted = [...athletes]
      .map((a) => ({ id: a.id, rand: Math.random() }))
      .sort((a, b) => {
        const diffPlayed = (stats.playCounts[a.id] || 0) - (stats.playCounts[b.id] || 0);
        if (diffPlayed !== 0) return diffPlayed;
        const diffLast = (stats.lastPlayedMatch[a.id] || 0) - (stats.lastPlayedMatch[b.id] || 0);
        if (diffLast !== 0) return diffLast;
        return a.rand - b.rand;
      });

    const needed = Math.min(sorted.length, teamSize * 2);
    const candidateLimit = Math.min(sorted.length, needed + 6);
    const candidates = sorted.slice(0, candidateLimit).map((item) => item.id);
    const sizeA = Math.min(teamSize, needed);

    const poolCombos = getIndexCombinations(candidates.length, needed);
    let bestScore = [Infinity, Infinity, Infinity, Infinity];
    let bestSplits = [];

    poolCombos.forEach((poolIndices) => {
      const pool = poolIndices.map((idx) => candidates[idx]);
      const sumPlayed = pool.reduce((acc, id) => acc + (stats.playCounts[id] || 0), 0);
      const sumLast = pool.reduce((acc, id) => acc + (stats.lastPlayedMatch[id] || 0), 0);

      const splitCombos = getIndexCombinations(pool.length, sizeA);
      splitCombos.forEach((indicesA) => {
        const setA = new Set(indicesA);
        const teamAIds = [];
        const teamBIds = [];
        for (let i = 0; i < pool.length; i++) {
          if (setA.has(i)) teamAIds.push(pool[i]);
          else teamBIds.push(pool[i]);
        }

        const { maxPair, totalRepeat } = scoreTeamSplit(teamAIds, teamBIds, stats.partnerCounts);
        const score = [sumPlayed, maxPair, totalRepeat, sumLast];

        let cmp = 0;
        for (let k = 0; k < 4; k++) {
          if (score[k] !== bestScore[k]) {
            cmp = score[k] - bestScore[k];
            break;
          }
        }

        if (cmp < 0) {
          bestScore = score;
          bestSplits = [{ teamAIds, teamBIds }];
        } else if (cmp === 0) {
          bestSplits.push({ teamAIds, teamBIds });
        }
      });
    });

    const fallbackPool = candidates.slice(0, needed);
    const chosen = bestSplits[Math.floor(Math.random() * bestSplits.length)] || {
      teamAIds: fallbackPool.slice(0, sizeA),
      teamBIds: fallbackPool.slice(sizeA)
    };

    const teamA = {
      id: uid('team'),
      name: 'Equipe 1',
      playerIds: chosen.teamAIds,
      missingCount: Math.max(0, teamSize - chosen.teamAIds.length),
      played: 0,
      wins: 0,
      losses: 0,
      pointsFor: 0,
      pointsAgainst: 0
    };

    const teamB = {
      id: uid('team'),
      name: 'Equipe 2',
      playerIds: chosen.teamBIds,
      missingCount: Math.max(0, teamSize - chosen.teamBIds.length),
      played: 0,
      wins: 0,
      losses: 0,
      pointsFor: 0,
      pointsAgainst: 0
    };

    recordShuffleMatchPlayers(stats, teamA.playerIds, teamB.playerIds, nextMatchNumber);
    return { teamA, teamB };
  }

  /**
   * Garante uma prévia determinística dos próximos jogos embaralhados (pelo menos 6 equipes / 6 jogos).
   * @param {Object} state
   * @param {number} count
   */
  function ensureShuffledQueue(state, count = 6) {
    if (!state.tournament || state.tournament.mode !== 'shuffled_teams') return;
    if (!Array.isArray(state.tournament.upcomingShuffled)) {
      state.tournament.upcomingShuffled = [];
    }

    const stats = state.tournament.shuffleStats || { playCounts: {}, lastPlayedMatch: {}, partnerCounts: {} };
    const simStats = {
      playCounts: { ...(stats.playCounts || {}) },
      lastPlayedMatch: { ...(stats.lastPlayedMatch || {}) },
      partnerCounts: { ...(stats.partnerCounts || {}) }
    };

    // Aplica os jogos já enfileirados na simulação
    state.tournament.upcomingShuffled.forEach((item) => {
      recordShuffleMatchPlayers(simStats, item.teamA.playerIds, item.teamB.playerIds, item.matchNumber);
    });

    const currentNum = state.currentMatch ? state.currentMatch.matchNumber : state.tournament.matchCounter || 1;
    let nextNum =
      state.tournament.upcomingShuffled.length > 0
        ? state.tournament.upcomingShuffled[state.tournament.upcomingShuffled.length - 1].matchNumber + 1
        : currentNum + 1;

    while (state.tournament.upcomingShuffled.length < count) {
      const { teamA, teamB } = buildOptimalShuffledTeams(state, nextNum, simStats);
      state.tournament.upcomingShuffled.push({
        matchNumber: nextNum,
        teamA,
        teamB
      });
      nextNum += 1;
    }
  }

  /**
   * Recalcula os próximos jogos embaralhados (ex: quando um atleta sai ou é editado).
   */
  function refreshShuffledQueue() {
    const state = getState();
    if (!state.tournament || state.tournament.mode !== 'shuffled_teams') return;
    state.tournament.upcomingShuffled = [];
    ensureShuffledQueue(state, 6);
    saveState();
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
    } else if (mode === 'shuffled_teams') {
      const selected = App.Athletes ? App.Athletes.getSelectedAthletes() : [];
      const playCounts = {};
      const lastPlayedMatch = {};
      selected.forEach((a) => {
        playCounts[a.id] = 0;
        lastPlayedMatch[a.id] = 0;
      });

      const preservedPartners =
        previousFinished.length > 0 && state.tournament?.shuffleStats?.partnerCounts
          ? { ...state.tournament.shuffleStats.partnerCounts }
          : {};

      const shuffleStats = {
        playCounts,
        lastPlayedMatch,
        partnerCounts: preservedPartners
      };
      state.tournament.shuffleStats = shuffleStats;

      const { teamA, teamB } = buildOptimalShuffledTeams(state, baseMatchNumber + 1);
      state.teams = [teamA, teamB];
      state.currentMatch = buildCurrentMatch(teamA.id, teamB.id, baseMatchNumber + 1, targetPoints);
      state.tournament.upcomingShuffled = [];
      ensureShuffledQueue(state, 6);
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

    const teamAObj = state.teams.find((t) => t.id === match.teamAId);
    const teamBObj = state.teams.find((t) => t.id === match.teamBId);
    const isShuffledMode = state.tournament.mode === 'shuffled_teams';

    const finishedRecord = {
      id: match.id,
      matchNumber: match.matchNumber,
      teamAId: match.teamAId,
      teamBId: match.teamBId,
      teamAName: isShuffledMode ? getTeamPlayersLabel(state, teamAObj) : teamAObj?.name || 'Equipe A',
      teamBName: isShuffledMode ? getTeamPlayersLabel(state, teamBObj) : teamBObj?.name || 'Equipe B',
      winnerName: isShuffledMode ? getTeamPlayersLabel(state, winnerTeam) : winnerTeam?.name || 'Equipe',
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
    } else if (state.tournament.mode === 'shuffled_teams') {
      state.tournament.matches.push(finishedRecord);

      const nextNum = match.matchNumber + 1;
      state.tournament.matchCounter = nextNum;

      let nextPair = null;
      if (Array.isArray(state.tournament.upcomingShuffled) && state.tournament.upcomingShuffled.length > 0) {
        nextPair = state.tournament.upcomingShuffled.shift();
        recordShuffleMatchPlayers(
          state.tournament.shuffleStats,
          nextPair.teamA.playerIds,
          nextPair.teamB.playerIds,
          nextNum
        );
      } else {
        nextPair = buildOptimalShuffledTeams(state, nextNum);
      }

      const { teamA, teamB } = nextPair;
      state.teams = [teamA, teamB];
      nextMatch = buildCurrentMatch(teamA.id, teamB.id, nextNum, nextTarget);
      ensureShuffledQueue(state, 6);

      const labelA = getTeamPlayersLabel(state, teamA);
      const labelB = getTeamPlayersLabel(state, teamB);
      nextInfoText = `Equipes embaralhadas (#${nextNum}): ${labelA} × ${labelB}`;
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
          nextInfoText = `A VOLTA! ${retName} retornou após 1 jogo fora para enfrentar ${winnerTeam?.name}.`;
        } else if (streaks[winnerId] >= 2) {
          // Venceu 2 seguidas: sai para esperar 1 partida fora ("A Volta")
          streaks[winnerId] = 0;
          state.tournament.waitingReturn = { teamId: winnerId };
          const nextAId = state.tournament.queue.shift();
          const nextBId = state.tournament.queue.shift();
          nextMatch = buildCurrentMatch(nextAId, nextBId, nextNum, nextTarget);
          const nA = state.teams.find((t) => t.id === nextAId)?.name || 'Equipe A';
          const nB = state.teams.find((t) => t.id === nextBId)?.name || 'Equipe B';
          nextInfoText = `2 vitórias seguidas! ${winnerTeam?.name} entrou em "A Volta" (espera 1 jogo). Próximo: ${nA} × ${nB}.`;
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
    if (App.Teams) {
      App.Teams.renderTeams();
      App.Teams.renderSetupSummary();
    }

    return {
      matchNumber: finishedRecord.matchNumber,
      teamAName: finishedRecord.teamAName,
      teamBName: finishedRecord.teamBName,
      scoreA: finishedRecord.scoreA,
      scoreB: finishedRecord.scoreB,
      winnerName: finishedRecord.winnerName,
      finalScore: `${match.scoreA} × ${match.scoreB}`,
      nextInfoText,
      hasNextMatch: Boolean(nextMatch)
    };
  }

  App.Tournament = {
    drawGames,
    launchGamesWithCountdown,
    startTournament,
    completeCurrentMatch,
    refreshShuffledQueue,
    ensureShuffledQueue
  };
})(window.PlacarApp);
