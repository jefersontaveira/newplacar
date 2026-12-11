/**
 * js/scoreboard.js
 * Placar ao vivo, pontuação por jogador/equipe, finalização automática ao atingir a meta e fila de jogos.
 */

window.PlacarApp = window.PlacarApp || {};

(function (App) {
  const { getState, saveState, showToast } = App.Storage;

  /**
   * Adiciona 1 ponto para uma equipe (e opcionalmente para um atleta específico).
   * @param {'A'|'B'} side
   * @param {string|null} athleteId
   */
  function addPoint(side, athleteId = null) {
    const state = getState();
    const match = state.currentMatch;
    if (!match) return;

    if (side === 'A') {
      match.scoreA += 1;
    } else {
      match.scoreB += 1;
    }

    if (athleteId) {
      match.playerPoints[athleteId] = (match.playerPoints[athleteId] || 0) + 1;
      const ath = state.athletes.find((a) => a.id === athleteId);
      if (ath) {
        ath.pointsToday = (ath.pointsToday || 0) + 1;
        ath.totalPoints = (ath.totalPoints || 0) + 1;
      }
    }

    match.pointHistory.push({ side, athleteId });
    saveState();

    // Verifica finalização automática ao atingir a pontuação definida para esta partida
    const target = parseInt(match.targetPoints, 10) || parseInt(state.settings.defaultTargetPoints, 10) || 12;
    if (match.scoreA >= target || match.scoreB >= target) {
      finishMatch();
      return;
    }

    render();
    if (App.Athletes) App.Athletes.render();
    if (App.Ranking) App.Ranking.render();
  }

  /**
   * Remove 1 ponto de uma equipe (e de um atleta, se informado).
   * @param {'A'|'B'} side
   * @param {string|null} athleteId
   */
  function removePoint(side, athleteId = null) {
    const state = getState();
    const match = state.currentMatch;
    if (!match) return;

    if (side === 'A' && match.scoreA <= 0) return;
    if (side === 'B' && match.scoreB <= 0) return;

    if (athleteId) {
      if ((match.playerPoints[athleteId] || 0) <= 0) return;
      match.playerPoints[athleteId] -= 1;
      const ath = state.athletes.find((a) => a.id === athleteId);
      if (ath) {
        ath.pointsToday = Math.max(0, (ath.pointsToday || 0) - 1);
        ath.totalPoints = Math.max(0, (ath.totalPoints || 0) - 1);
      }
    }

    if (side === 'A') {
      match.scoreA = Math.max(0, match.scoreA - 1);
    } else {
      match.scoreB = Math.max(0, match.scoreB - 1);
    }

    saveState();
    render();
    if (App.Athletes) App.Athletes.render();
    if (App.Ranking) App.Ranking.render();
  }

  /**
   * Desfaz o último ponto registrado no histórico da partida atual.
   */
  function undoLastPoint() {
    const state = getState();
    const match = state.currentMatch;
    if (!match || !match.pointHistory || match.pointHistory.length === 0) {
      showToast('Nenhum ponto para desfazer nesta partida.');
      return;
    }

    const last = match.pointHistory.pop();
    if (last.side === 'A') {
      match.scoreA = Math.max(0, match.scoreA - 1);
    } else {
      match.scoreB = Math.max(0, match.scoreB - 1);
    }

    if (last.athleteId) {
      match.playerPoints[last.athleteId] = Math.max(0, (match.playerPoints[last.athleteId] || 0) - 1);
      const ath = state.athletes.find((a) => a.id === last.athleteId);
      if (ath) {
        ath.pointsToday = Math.max(0, (ath.pointsToday || 0) - 1);
        ath.totalPoints = Math.max(0, (ath.totalPoints || 0) - 1);
      }
    }

    saveState();
    render();
    if (App.Athletes) App.Athletes.render();
    if (App.Ranking) App.Ranking.render();
    showToast('Último ponto desfeito.');
  }

  /**
   * Finaliza a partida atual e exibe o modal de resultado.
   */
  function finishMatch() {
    if (!App.Tournament) return;
    const summary = App.Tournament.completeCurrentMatch();
    if (!summary) return;

    render();
    if (App.Athletes) App.Athletes.render();
    if (App.Ranking) App.Ranking.render();

    if (App.CloudSync && typeof App.CloudSync.scheduleSync === 'function') {
      const state = getState();
      App.CloudSync.scheduleSync(true, {
        ...summary,
        mode: state.tournament?.mode || state.settings?.gameMode || ''
      });
    }

    showResultModal(summary);
  }

  /**
   * Exibe o modal de conclusão da partida.
   * @param {Object} summary
   */
  function showResultModal(summary) {
    const modal = document.getElementById('matchResultModal');
    if (!modal) return;

    document.getElementById('modalWinnerTitle').textContent = `${summary.winnerName} venceu!`;
    document.getElementById('modalFinalScore').textContent = summary.finalScore;
    document.getElementById('modalNextInfo').textContent = summary.nextInfoText;

    const btnNext = document.getElementById('btnModalNextMatch');
    if (btnNext) {
      btnNext.innerHTML = summary.hasNextMatch
        ? `Próxima Partida ${App.Icons.get('play')}`
        : 'Concluir Rodada';
    }

    App.Storage.syncModalOrientation?.(modal);
    modal.hidden = false;
  }

  /**
   * Renderiza a lista de jogadores com botões +1 / -1 de pontuação individual.
   * @param {string} containerId
   * @param {Object} team
   * @param {'A'|'B'} side
   */
  function renderTeamPlayers(containerId, team, side) {
    const state = getState();
    const match = state.currentMatch;
    const container = document.getElementById(containerId);
    if (!container || !team || !match) return;

    container.innerHTML = '';

    team.playerIds.forEach((pid) => {
      const ath = state.athletes.find((a) => a.id === pid);
      const ptsMatch = match.playerPoints[pid] || 0;

      const row = document.createElement('div');
      row.className = 'player-score-row';

      const info = document.createElement('div');
      info.className = 'player-score-info';

      const nameEl = document.createElement('span');
      nameEl.className = 'player-score-name';
      nameEl.textContent = ath ? ath.name : 'Atleta';

      const ptsEl = document.createElement('span');
      ptsEl.className = 'player-score-pts';
      ptsEl.textContent = `${ptsMatch} pt(s) no jogo • ${ath ? ath.pointsToday || 0 : 0} hoje`;

      info.append(nameEl, ptsEl);

      const btns = document.createElement('div');
      btns.className = 'player-score-btns';

      const btnMinus = document.createElement('button');
      btnMinus.type = 'button';
      btnMinus.className = 'btn-point btn-point-minus';
      btnMinus.textContent = '-1';
      btnMinus.setAttribute('aria-label', `Remover 1 ponto de ${ath ? ath.name : 'atleta'}`);
      btnMinus.addEventListener('click', () => removePoint(side, pid));

      const btnPlus = document.createElement('button');
      btnPlus.type = 'button';
      btnPlus.className = `btn-point ${side === 'A' ? 'btn-point-plus-a' : 'btn-point-plus-b'}`;
      btnPlus.textContent = '+1';
      btnPlus.setAttribute('aria-label', `Adicionar 1 ponto para ${ath ? ath.name : 'atleta'}`);
      btnPlus.addEventListener('click', () => addPoint(side, pid));

      btns.append(btnMinus, btnPlus);
      row.append(info, btns);
      container.appendChild(row);
    });
  }

  /**
   * Renderiza a fila de próximos jogos e o status de "A Volta".
   */
  function renderQueue() {
    const state = getState();
    const listEl = document.getElementById('queueList');
    const titleEl = document.getElementById('queueTitle');
    const subEl = document.getElementById('queueSubtitle');
    if (!listEl) return;

    listEl.innerHTML = '';

    if (state.tournament.mode === 'round_robin') {
      if (titleEl) titleEl.textContent = 'Próximos Jogos (Todos contra Todos)';
      const pending = state.tournament.matches.filter((m) => m.status === 'pending');
      if (subEl) subEl.textContent = `${pending.length} restante(s)`;

      if (pending.length === 0) {
        listEl.innerHTML = '<div class="muted">Última partida da tabela em andamento!</div>';
        return;
      }

      const getNames = (team) =>
        (team?.playerIds || [])
          .map((pid) => state.athletes.find((a) => a.id === pid)?.name || 'Atleta')
          .join(' / ');

      pending.forEach((m) => {
        const teamAObj = state.teams.find((t) => t.id === m.teamAId);
        const teamBObj = state.teams.find((t) => t.id === m.teamBId);
        const tA = teamAObj?.name || 'Equipe A';
        const tB = teamBObj?.name || 'Equipe B';
        const namesA = getNames(teamAObj);
        const namesB = getNames(teamBObj);
        const item = document.createElement('div');
        item.className = 'queue-item';
        item.innerHTML = `<span class="queue-item-text"><strong>#${m.matchNumber}</strong> <span class="queue-team-name">${tA}${namesA ? ` (${namesA})` : ''}</span> <span>×</span> <span class="queue-team-name">${tB}${namesB ? ` (${namesB})` : ''}</span></span><span class="badge badge-dark">Aguardando</span>`;
        listEl.appendChild(item);
      });
    } else if (state.tournament.mode === 'shuffled_teams') {
      if (titleEl) titleEl.textContent = 'Próximas Equipes (Embaralhadas)';
      if (App.Tournament && App.Tournament.ensureShuffledQueue) {
        App.Tournament.ensureShuffledQueue(state, 6);
      }
      const upcoming = state.tournament.upcomingShuffled || [];
      if (subEl) subEl.textContent = `Próximos ${upcoming.length} jogos (${upcoming.length * 2} equipes)`;

      if (upcoming.length === 0) {
        listEl.innerHTML = '<div class="muted">Marque mais atletas para gerar os próximos jogos.</div>';
        return;
      }

      const getNames = (team) =>
        (team?.playerIds || [])
          .map((pid) => state.athletes.find((a) => a.id === pid)?.name || 'Atleta')
          .join(' / ');

      upcoming.forEach((u) => {
        const item = document.createElement('div');
        item.className = 'queue-item';
        item.innerHTML = `<span class="queue-item-text"><strong>#${u.matchNumber}</strong> <span class="queue-team-name">${getNames(u.teamA)}</span> <span>×</span> <span class="queue-team-name">${getNames(u.teamB)}</span></span><span class="badge badge-dark">Próximo</span>`;
        listEl.appendChild(item);
      });
    } else {
      if (titleEl) titleEl.textContent = 'Fila de Espera (Rei da Quadra)';
      if (subEl) subEl.textContent = `${state.tournament.queue.length} na fila`;

      const getNames = (team) =>
        (team?.playerIds || [])
          .map((pid) => state.athletes.find((a) => a.id === pid)?.name || 'Atleta')
          .join(' / ');

      if (state.tournament.waitingReturn?.teamId) {
        const retTeam = state.teams.find((t) => t.id === state.tournament.waitingReturn.teamId);
        const retNames = getNames(retTeam);
        const voltaItem = document.createElement('div');
        voltaItem.className = 'queue-item is-volta';
        voltaItem.innerHTML = `<span>${App.Icons.get('refresh', 'ui-icon-red')} <strong>${retTeam ? retTeam.name : 'Equipe'}</strong>${retNames ? ` (${retNames})` : ''}</span><span class="badge badge-red">A Volta</span>`;
        listEl.appendChild(voltaItem);
      }

      if (state.tournament.queue.length === 0 && !state.tournament.waitingReturn) {
        listEl.innerHTML = '<div class="muted">Sem outras equipes na fila.</div>';
        return;
      }

      state.tournament.queue.forEach((tid, idx) => {
        const team = state.teams.find((t) => t.id === tid);
        const names = getNames(team);
        const item = document.createElement('div');
        item.className = 'queue-item';
        item.innerHTML = `<span><strong>${idx + 1}º</strong> ${team ? team.name : 'Equipe'}${names ? ` (${names})` : ''}</span><span class="badge badge-dark">Na fila</span>`;
        listEl.appendChild(item);
      });
    }
  }

  /**
   * Renderiza o histórico de partidas finalizadas hoje.
   */
  function renderHistory() {
    const state = getState();
    const card = document.getElementById('matchHistoryCard');
    const list = document.getElementById('matchHistoryList');
    const countBadge = document.getElementById('finishedCountBadge');
    if (!card || !list) return;

    const finished = (state.tournament.matches || []).filter((m) => m.status === 'finished');
    if (finished.length === 0) {
      card.hidden = true;
      return;
    }

    card.hidden = false;
    if (countBadge) countBadge.textContent = String(finished.length);
    list.innerHTML = '';

    [...finished].reverse().forEach((m) => {
      const tA = m.teamAName || state.teams.find((t) => t.id === m.teamAId)?.name || 'Equipe A';
      const tB = m.teamBName || state.teams.find((t) => t.id === m.teamBId)?.name || 'Equipe B';
      const winner = m.winnerName || state.teams.find((t) => t.id === m.winnerId)?.name || '';
      const row = document.createElement('div');
      row.className = 'history-item';
      row.innerHTML = `
        <span><strong>#${m.matchNumber}</strong> ${tA} <strong>${m.scoreA} × ${m.scoreB}</strong> ${tB}</span>
        <span class="badge badge-yellow">${App.Icons.get('trophy')} ${winner}</span>
      `;
      list.appendChild(row);
    });
  }

  /**
   * Atualiza os indicadores de placar ao vivo no cabeçalho e na barra inferior.
   */
  function updateLiveIndicators() {
    const state = getState();
    const match = state.currentMatch;
    const navBadge = document.getElementById('navLiveBadge');
    const headerScore = document.getElementById('headerMatchScore');
    const quickBtn = document.getElementById('btnQuickPlacar');

    if (match) {
      const scoreText = `${match.scoreA}×${match.scoreB}`;
      if (navBadge) {
        navBadge.textContent = scoreText;
        navBadge.hidden = false;
      }
      if (headerScore) headerScore.textContent = scoreText;
      if (quickBtn) quickBtn.hidden = false;
    } else {
      if (navBadge) navBadge.hidden = true;
      if (quickBtn) quickBtn.hidden = true;
    }
  }

  /**
   * Renderiza toda a tela do Placar ao Vivo.
   */
  function render() {
    const state = getState();
    const match = state.currentMatch;

    const emptyState = document.getElementById('noMatchState');
    const activeState = document.getElementById('activeMatchState');
    const modeBadge = document.getElementById('tournamentModeBadge');
    const targetInput = document.getElementById('inputTargetPoints');

    if (modeBadge) {
      if (!state.tournament.active && (!state.tournament.matches || state.tournament.matches.length === 0)) {
        modeBadge.textContent = 'Nenhum torneio ativo';
      } else {
        const modeLabels = {
          round_robin: 'Modo: Todos contra Todos',
          king_volta: 'Modo: Rei da Quadra (A Volta)',
          shuffled_teams: 'Modo: Equipes Embaralhadas'
        };
        modeBadge.textContent = modeLabels[state.tournament.mode] || 'Modo: Todos contra Todos';
      }
    }

    if (targetInput) {
      const currentTarget = match
        ? match.targetPoints
        : state.settings.defaultTargetPoints || 12;
      targetInput.value = String(currentTarget);
    }

    updateLiveIndicators();
    renderHistory();

    if (!match) {
      if (emptyState) emptyState.hidden = false;
      if (activeState) activeState.hidden = true;

      const defaultActions = document.getElementById('noMatchDefaultActions');
      const readyActions = document.getElementById('noMatchReadyActions');
      const hasTeams = state.teams && state.teams.length >= 2;
      if (defaultActions) defaultActions.hidden = hasTeams;
      if (readyActions) readyActions.hidden = !hasTeams;

      closeFullscreen();
      return;
    }

    if (emptyState) emptyState.hidden = true;
    if (activeState) activeState.hidden = false;

    const teamA = state.teams.find((t) => t.id === match.teamAId);
    const teamB = state.teams.find((t) => t.id === match.teamBId);

    document.getElementById('matchLabel').textContent = `Partida #${match.matchNumber}`;
    document.getElementById('matchRuleInfo').textContent = `Meta: ${match.targetPoints} pts`;

    const waitingBadge = document.getElementById('waitingReturnBadge');
    if (waitingBadge) {
      if (state.tournament.mode === 'king_volta' && state.tournament.waitingReturn?.teamId) {
        const retName = state.teams.find((t) => t.id === state.tournament.waitingReturn.teamId)?.name || 'Equipe';
        waitingBadge.innerHTML = `${App.Icons.get('refresh')} A Volta: ${retName}`;
        waitingBadge.hidden = false;
      } else {
        waitingBadge.hidden = true;
      }
    }

    document.getElementById('teamAName').textContent = teamA ? teamA.name : 'Equipe A';
    document.getElementById('teamBName').textContent = teamB ? teamB.name : 'Equipe B';
    document.getElementById('teamAScore').textContent = String(match.scoreA);
    document.getElementById('teamBScore').textContent = String(match.scoreB);

    const streakAEl = document.getElementById('teamAStreak');
    const streakBEl = document.getElementById('teamBStreak');
    const sA = state.tournament.streaks?.[match.teamAId] || 0;
    const sB = state.tournament.streaks?.[match.teamBId] || 0;

    if (streakAEl) {
      streakAEl.hidden = state.tournament.mode !== 'king_volta' || sA === 0;
      streakAEl.innerHTML = `${App.Icons.get('flame', 'ui-icon-yellow')} ${sA} vitória(s) seguida(s)`;
    }
    if (streakBEl) {
      streakBEl.hidden = state.tournament.mode !== 'king_volta' || sB === 0;
      streakBEl.innerHTML = `${App.Icons.get('flame', 'ui-icon-red')} ${sB} vitória(s) seguida(s)`;
    }

    renderTeamPlayers('teamAPlayers', teamA, 'A');
    renderTeamPlayers('teamBPlayers', teamB, 'B');
    renderQueue();
    renderFullscreen();
  }

  /**
   * Atualiza o placar em tela cheia quando aberto.
   */
  function renderFullscreen() {
    const overlay = document.getElementById('fullscreenScoreboard');
    const state = getState();
    const match = state.currentMatch;
    if (!overlay || overlay.hidden || !match) return;

    const teamA = state.teams.find((t) => t.id === match.teamAId);
    const teamB = state.teams.find((t) => t.id === match.teamBId);

    document.getElementById('fsMatchLabel').textContent = `Partida #${match.matchNumber}`;
    document.getElementById('fsRuleInfo').textContent = `Meta: ${match.targetPoints} pts`;
    document.getElementById('fsTeamAName').textContent = teamA ? teamA.name : 'Equipe A';
    document.getElementById('fsTeamBName').textContent = teamB ? teamB.name : 'Equipe B';
    document.getElementById('fsTeamAScore').textContent = String(match.scoreA);
    document.getElementById('fsTeamBScore').textContent = String(match.scoreB);

    renderTeamPlayers('fsTeamAPlayers', teamA, 'A');
    renderTeamPlayers('fsTeamBPlayers', teamB, 'B');
  }

  function openFullscreen() {
    const state = getState();
    if (!state.currentMatch) return;
    const overlay = document.getElementById('fullscreenScoreboard');
    if (!overlay) return;

    overlay.hidden = false;
    renderFullscreen();

    if (document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen().catch(() => {});
    }
  }

  function closeFullscreen() {
    const overlay = document.getElementById('fullscreenScoreboard');
    const stage = document.getElementById('fsStage');
    if (overlay) overlay.hidden = true;
    if (stage) stage.classList.remove('fs-rotated');
    document.querySelectorAll('.modal-backdrop').forEach((m) => m.classList.remove('modal-fs-rotated'));

    if (screen.orientation && screen.orientation.unlock) {
      try {
        screen.orientation.unlock();
      } catch (_) {}
    }
    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
  }

  async function toggleRotateFullscreen() {
    const stage = document.getElementById('fsStage');
    if (!stage) return;

    // Tenta travar orientação nativa em paisagem; se não suportado, usa rotação CSS 90°
    if (screen.orientation && screen.orientation.lock) {
      try {
        const isLandscape = screen.orientation.type.startsWith('landscape');
        await screen.orientation.lock(isLandscape ? 'portrait' : 'landscape');
        stage.classList.remove('fs-rotated');
        return;
      } catch (_) {
        // Fallback para rotação CSS
      }
    }
    stage.classList.toggle('fs-rotated');
    document.querySelectorAll('.modal-backdrop').forEach((m) => App.Storage.syncModalOrientation?.(m));
  }

  /**
   * Inverte os lados do placar (Equipe A <-> Equipe B) preservando pontuação e histórico de desfazer.
   */
  function swapSides() {
    const state = getState();
    const match = state.currentMatch;
    if (!match) return;

    const tmpId = match.teamAId;
    match.teamAId = match.teamBId;
    match.teamBId = tmpId;

    const tmpScore = match.scoreA;
    match.scoreA = match.scoreB;
    match.scoreB = tmpScore;

    if (Array.isArray(match.pointHistory)) {
      match.pointHistory = match.pointHistory.map((item) => ({
        ...item,
        side: item.side === 'A' ? 'B' : 'A'
      }));
    }

    saveState();
    render();
    showToast('Lados do placar invertidos!');
  }

  let editingSide = null;

  /**
   * Renderiza a lista de jogadores no modal de edição da equipe em quadra.
   */
  function renderEditPlayersModal() {
    const state = getState();
    const match = state.currentMatch;
    if (!match || !editingSide) return;

    const teamId = editingSide === 'A' ? match.teamAId : match.teamBId;
    const team = state.teams.find((t) => t.id === teamId);
    if (!team) return;

    document.getElementById('editPlayersBadge').textContent = editingSide === 'A' ? 'EQUIPE A' : 'EQUIPE B';
    document.getElementById('editPlayersTitle').textContent = `Editar: ${team.name}`;

    const listEl = document.getElementById('editPlayersCurrentList');
    listEl.innerHTML = '';

    if (team.playerIds.length === 0) {
      listEl.innerHTML = '<div class="muted">Nenhum jogador nesta equipe.</div>';
    } else {
      team.playerIds.forEach((pid) => {
        const ath = state.athletes.find((a) => a.id === pid);
        const row = document.createElement('div');
        row.className = 'edit-player-row';

        const nameSpan = document.createElement('strong');
        nameSpan.textContent = ath ? ath.name : 'Atleta';

        const btnRem = document.createElement('button');
        btnRem.type = 'button';
        btnRem.className = 'btn btn-xs btn-outline-danger';
        btnRem.textContent = 'Remover';
        btnRem.addEventListener('click', () => {
          team.playerIds = team.playerIds.filter((id) => id !== pid);
          const uncheckEl = document.getElementById('chkUnselectRemoved');
          if (uncheckEl && uncheckEl.checked && ath) {
            ath.selectedToday = false;
          }
          saveState();
          if (App.Tournament && App.Tournament.refreshShuffledQueue) {
            App.Tournament.refreshShuffledQueue();
          }
          if (App.Athletes) App.Athletes.render();
          if (App.Teams) {
            App.Teams.renderTeams();
            App.Teams.renderSetupSummary();
          }
          render();
          renderEditPlayersModal();
          showToast(`${ath ? ath.name : 'Jogador'} removido da equipe.`);
        });

        row.append(nameSpan, btnRem);
        listEl.appendChild(row);
      });
    }

    const selectEl = document.getElementById('selectAddPlayerToTeam');
    if (selectEl) {
      const currentIds = new Set(team.playerIds);
      const available = [...state.athletes]
        .filter((a) => !currentIds.has(a.id))
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

      selectEl.innerHTML = '';
      if (available.length === 0) {
        const opt = document.createElement('option');
        opt.value = '';
        opt.textContent = 'Nenhum outro atleta cadastrado';
        selectEl.appendChild(opt);
      } else {
        available.forEach((a) => {
          const opt = document.createElement('option');
          opt.value = a.id;
          opt.textContent = a.selectedToday ? a.name : `${a.name} (fora de hoje)`;
          selectEl.appendChild(opt);
        });
      }
    }
  }

  function openEditPlayersModal(side) {
    const state = getState();
    if (!state.currentMatch) return;
    editingSide = side;
    renderEditPlayersModal();
    const modal = document.getElementById('editPlayersModal');
    if (modal) {
      App.Storage.syncModalOrientation?.(modal);
      modal.hidden = false;
    }
  }

  /**
   * Inicializa os eventos do placar.
   */
  function init() {
    document.getElementById('btnTeamAPlus')?.addEventListener('click', () => addPoint('A', null));
    document.getElementById('btnTeamAMinus')?.addEventListener('click', () => removePoint('A', null));
    document.getElementById('btnTeamBPlus')?.addEventListener('click', () => addPoint('B', null));
    document.getElementById('btnTeamBMinus')?.addEventListener('click', () => removePoint('B', null));
    document.getElementById('btnSwapSides')?.addEventListener('click', swapSides);
    document.getElementById('btnEditTeamA')?.addEventListener('click', () => openEditPlayersModal('A'));
    document.getElementById('btnEditTeamB')?.addEventListener('click', () => openEditPlayersModal('B'));
    document.getElementById('btnUndoPoint')?.addEventListener('click', undoLastPoint);
    document.getElementById('btnFinishMatch')?.addEventListener('click', finishMatch);

    document.getElementById('btnCloseEditPlayers')?.addEventListener('click', () => {
      document.getElementById('editPlayersModal').hidden = true;
      editingSide = null;
    });

    document.getElementById('btnAddPlayerToTeam')?.addEventListener('click', () => {
      const state = getState();
      const match = state.currentMatch;
      const selectEl = document.getElementById('selectAddPlayerToTeam');
      const pid = selectEl?.value;
      if (!match || !editingSide || !pid) return;

      const teamId = editingSide === 'A' ? match.teamAId : match.teamBId;
      const team = state.teams.find((t) => t.id === teamId);
      const ath = state.athletes.find((a) => a.id === pid);
      if (!team || !ath || team.playerIds.includes(pid)) return;

      team.playerIds.push(pid);
      ath.selectedToday = true;
      saveState();
      if (App.Tournament && App.Tournament.refreshShuffledQueue) {
        App.Tournament.refreshShuffledQueue();
      }
      if (App.Athletes) App.Athletes.render();
      if (App.Teams) {
        App.Teams.renderTeams();
        App.Teams.renderSetupSummary();
      }
      render();
      renderEditPlayersModal();
      showToast(`${ath.name} adicionado à equipe!`);
    });

    const targetInput = document.getElementById('inputTargetPoints');
    const btnConfirmTarget = document.getElementById('btnConfirmTargetPoints');

    function handleTargetPointsConfirm() {
      if (!targetInput) return;
      const state = getState();
      const prevVal = state.currentMatch
        ? state.currentMatch.targetPoints
        : state.settings.defaultTargetPoints || 12;
      const val = Math.max(1, Math.min(99, parseInt(targetInput.value, 10) || prevVal));
      targetInput.value = String(val);

      if (val === prevVal) {
        showToast(`A meta já está em ${val} pontos.`);
        return;
      }

      const willAutoFinish = Boolean(
        state.currentMatch && (state.currentMatch.scoreA >= val || state.currentMatch.scoreB >= val)
      );

      App.Storage.showConfirmModal({
        badge: 'META DE PONTOS',
        title: `Alterar meta para ${val} pontos?`,
        message: willAutoFinish
          ? `O placar atual (${state.currentMatch.scoreA}×${state.currentMatch.scoreB}) já atingiu ${val} pontos. Ao confirmar, a partida será finalizada.`
          : state.currentMatch
            ? `A meta da partida atual passará de ${prevVal} para ${val} pontos.`
            : `A meta padrão das partidas passará de ${prevVal} para ${val} pontos.`,
        okText: 'Confirmar',
        onConfirm: () => {
          if (state.currentMatch) {
            state.currentMatch.targetPoints = val;
            saveState();
            if (state.currentMatch.scoreA >= val || state.currentMatch.scoreB >= val) {
              finishMatch();
              return;
            }
            render();
          } else {
            state.settings.defaultTargetPoints = val;
            const defInput = document.getElementById('inputDefaultTarget');
            if (defInput) defInput.value = String(val);
            saveState();
          }
          showToast(`Meta definida para ${val} pontos.`);
        },
        onCancel: () => {
          targetInput.value = String(prevVal);
        }
      });
    }

    if (btnConfirmTarget) {
      btnConfirmTarget.addEventListener('click', handleTargetPointsConfirm);
    }
    if (targetInput) {
      targetInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          handleTargetPointsConfirm();
        }
      });
    }

    document.getElementById('btnModalNextMatch')?.addEventListener('click', () => {
      document.getElementById('matchResultModal').hidden = true;
      render();
    });

    document.getElementById('btnModalViewRanking')?.addEventListener('click', () => {
      document.getElementById('matchResultModal').hidden = true;
      closeFullscreen();
      if (App.navigateTo) App.navigateTo('ranking');
    });

    document.getElementById('btnPlacarStartGames')?.addEventListener('click', () => {
      if (App.Tournament) App.Tournament.launchGamesWithCountdown();
    });

    // Controles do Modo Tela Cheia
    document.getElementById('btnEnterFullscreen')?.addEventListener('click', openFullscreen);
    document.getElementById('btnFsExit')?.addEventListener('click', closeFullscreen);
    document.getElementById('btnFsRotate')?.addEventListener('click', toggleRotateFullscreen);
    document.getElementById('btnFsSwap')?.addEventListener('click', swapSides);
    document.getElementById('fsBtnEditTeamA')?.addEventListener('click', () => openEditPlayersModal('A'));
    document.getElementById('fsBtnEditTeamB')?.addEventListener('click', () => openEditPlayersModal('B'));
    document.getElementById('btnFsUndo')?.addEventListener('click', undoLastPoint);
    document.getElementById('fsBtnTeamAPlus')?.addEventListener('click', () => addPoint('A', null));
    document.getElementById('fsBtnTeamAMinus')?.addEventListener('click', () => removePoint('A', null));
    document.getElementById('fsBtnTeamBPlus')?.addEventListener('click', () => addPoint('B', null));
    document.getElementById('fsBtnTeamBMinus')?.addEventListener('click', () => removePoint('B', null));

    render();
  }

  App.Scoreboard = {
    init,
    render,
    addPoint,
    removePoint,
    undoLastPoint,
    openFullscreen
  };
})(window.PlacarApp);
