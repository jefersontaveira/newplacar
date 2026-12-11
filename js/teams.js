/**
 * js/teams.js
 * Sorteio de equipes (2, 3 ou 4 jogadores) a partir dos atletas presentes.
 */

window.PlacarApp = window.PlacarApp || {};

(function (App) {
  const { getState, saveState, uid, showToast, showConfirmModal } = App.Storage;

  /**
   * Embaralha um array usando Fisher-Yates.
   * @param {Array} arr
   * @returns {Array}
   */
  function shuffle(arr) {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  /**
   * Lê e sincroniza o tamanho da equipe diretamente do seletor da tela.
   * @returns {number}
   */
  function syncAndGetTeamSize() {
    const state = getState();
    const selSize = document.getElementById('selectTeamSize');
    if (selSize && selSize.value) {
      const parsed = parseInt(selSize.value, 10);
      if (parsed >= 2 && parsed <= 4) {
        state.settings.teamSize = parsed;
      }
    }
    return parseInt(state.settings.teamSize, 10) || 2;
  }

  /**
   * Atualiza o resumo e os botões progressivos (Sortear Equipes -> Sortear Jogos -> Iniciar Jogos).
   */
  function renderSetupSummary() {
    const state = getState();
    const selected = App.Athletes ? App.Athletes.getSelectedAthletes() : [];
    const teamSize = syncAndGetTeamSize();
    const fullTeams = Math.floor(selected.length / teamSize);
    const remainder = selected.length % teamSize;
    const totalTeams = fullTeams + (remainder > 0 ? 1 : 0);

    const el = document.getElementById('drawPreviewInfo');
    if (el) {
      el.innerHTML =
        `Atletas marcados hoje: <strong>${selected.length}</strong> • ` +
        `Equipes possíveis (${teamSize}/time): <strong>${totalTeams}</strong>` +
        (remainder > 0
          ? ` • <span style="color: var(--red);">1 equipe incompleta (precisará de reserva)</span>`
          : '');
    }

    const hasTeams = state.teams && state.teams.length >= 2;
    const gamesReady = Boolean(state.tournament?.gamesDrawn || state.currentMatch);

    const drawGamesWrap = document.getElementById('teamsDrawGamesWrap');
    const drawnGamesCard = document.getElementById('drawnGamesCard');
    const bottomWrap = document.getElementById('teamsBottomStartWrap');

    if (drawGamesWrap) {
      drawGamesWrap.hidden = !hasTeams || gamesReady;
    }
    if (drawnGamesCard) {
      drawnGamesCard.hidden = !(hasTeams && gamesReady);
    }
    if (bottomWrap) {
      bottomWrap.hidden = !(hasTeams && gamesReady);
    }

    if (hasTeams && gamesReady) {
      renderDrawnGames();
    }
  }

  /**
   * Renderiza a lista de jogos sorteados na aba de Equipes (Etapa 3).
   */
  function renderDrawnGames() {
    const state = getState();
    const listEl = document.getElementById('drawnGamesList');
    const badgeEl = document.getElementById('drawnGamesCountBadge');
    if (!listEl) return;

    listEl.innerHTML = '';

    if (state.tournament.mode === 'round_robin') {
      const matches = state.tournament.matches || [];
      if (badgeEl) badgeEl.textContent = `${matches.length} jogo(s)`;

      matches.forEach((m) => {
        const tA = state.teams.find((t) => t.id === m.teamAId)?.name || 'Equipe A';
        const tB = state.teams.find((t) => t.id === m.teamBId)?.name || 'Equipe B';
        const item = document.createElement('div');
        item.className = 'queue-item';
        item.innerHTML = `<span class="queue-item-text"><strong>#${m.matchNumber}</strong> <span class="queue-team-name">${tA}</span> <span>×</span> <span class="queue-team-name">${tB}</span></span><span class="badge badge-dark">${m.status === 'finished' ? `${m.scoreA}×${m.scoreB}` : 'Sorteado'}</span>`;
        listEl.appendChild(item);
      });
    } else if (state.tournament.mode === 'shuffled_teams') {
      const match = state.currentMatch;
      const upcoming = state.tournament.upcomingShuffled || [];
      if (badgeEl) badgeEl.textContent = 'Equipes Embaralhadas';

      const getNames = (team) =>
        (team?.playerIds || [])
          .map((pid) => state.athletes.find((a) => a.id === pid)?.name || 'Atleta')
          .join(' / ');

      if (match) {
        const teamA = state.teams.find((t) => t.id === match.teamAId);
        const teamB = state.teams.find((t) => t.id === match.teamBId);
        const firstItem = document.createElement('div');
        firstItem.className = 'queue-item';
        firstItem.innerHTML = `<span class="queue-item-text"><strong>#${match.matchNumber}</strong> <span class="queue-team-name">${getNames(teamA)}</span> <span>×</span> <span class="queue-team-name">${getNames(teamB)}</span></span><span class="badge badge-yellow">1º Jogo</span>`;
        listEl.appendChild(firstItem);
      }

      upcoming.forEach((u) => {
        const item = document.createElement('div');
        item.className = 'queue-item';
        item.innerHTML = `<span class="queue-item-text"><strong>#${u.matchNumber}</strong> <span class="queue-team-name">${getNames(u.teamA)}</span> <span>×</span> <span class="queue-team-name">${getNames(u.teamB)}</span></span><span class="badge badge-dark">Sequência</span>`;
        listEl.appendChild(item);
      });
    } else {
      const match = state.currentMatch;
      const queue = state.tournament.queue || [];
      if (badgeEl) badgeEl.textContent = 'Rei da Quadra';

      if (match) {
        const tA = state.teams.find((t) => t.id === match.teamAId)?.name || 'Equipe A';
        const tB = state.teams.find((t) => t.id === match.teamBId)?.name || 'Equipe B';
        const firstItem = document.createElement('div');
        firstItem.className = 'queue-item';
        firstItem.innerHTML = `<span><strong>Em Quadra (#${match.matchNumber})</strong> • ${tA} × ${tB}</span><span class="badge badge-yellow">1º Jogo</span>`;
        listEl.appendChild(firstItem);
      }

      queue.forEach((tid, idx) => {
        const team = state.teams.find((t) => t.id === tid);
        const item = document.createElement('div');
        item.className = 'queue-item';
        item.innerHTML = `<span><strong>${idx + 1}º na Fila</strong> • ${team ? team.name : 'Equipe'}</span><span class="badge badge-dark">Aguardando</span>`;
        listEl.appendChild(item);
      });
    }
  }

  /**
   * Sorteia as equipes com base nos atletas selecionados hoje.
   */
  function executeDrawTeams() {
    const state = getState();
    const selected = App.Athletes ? App.Athletes.getSelectedAthletes() : [];
    const teamSize = syncAndGetTeamSize();

    state.currentMatch = null;
    state.tournament.active = false;
    state.tournament.gamesDrawn = false;
    state.tournament.started = false;
    state.tournament.queue = [];
    state.tournament.waitingReturn = null;
    const hasFinished = (state.tournament?.matches || []).some((m) => m.status === 'finished');
    if (!hasFinished) {
      state.tournament.mode = state.settings.gameMode || 'round_robin';
      state.tournament.matches = [];
      state.tournament.streaks = {};
      state.tournament.shuffleStats = null;
      state.tournament.matchCounter = 0;
    }
    state.dayActive = true;
    if (!state.dayStartedAt) state.dayStartedAt = Date.now();

    const shuffled = shuffle(selected);
    const numTeams = Math.ceil(shuffled.length / teamSize);
    const teams = [];

    for (let i = 0; i < numTeams; i++) {
      const slice = shuffled.slice(i * teamSize, (i + 1) * teamSize);
      const missingCount = Math.max(0, teamSize - slice.length);
      teams.push({
        id: uid('team'),
        name: `Equipe ${i + 1}`,
        playerIds: slice.map((a) => a.id),
        missingCount,
        played: 0,
        wins: 0,
        losses: 0,
        pointsFor: 0,
        pointsAgainst: 0
      });
    }

    state.teams = teams;
    state.reserves = [];
    saveState();

    renderTeams();
    renderSetupSummary();
    if (App.Scoreboard) App.Scoreboard.render();
    if (App.Ranking) App.Ranking.render();
    if (App.updateDayToggleButton) App.updateDayToggleButton();
    showToast(`${teams.length} equipes sorteadas!`);
  }

  function drawTeams() {
    const state = getState();
    const selected = App.Athletes ? App.Athletes.getSelectedAthletes() : [];
    const teamSize = syncAndGetTeamSize();

    if (selected.length < teamSize + 1) {
      showToast(`Marque pelo menos ${teamSize + 1} atletas para formar 2 equipes.`);
      return;
    }

    if (state.currentMatch) {
      showConfirmModal({
        badge: 'NOVO SORTEIO',
        title: 'Sortear novas equipes?',
        message: 'Há uma partida em andamento. Sortear novamente encerrará a rodada atual.',
        okText: 'Sortear Novamente',
        onConfirm: executeDrawTeams
      });
      return;
    }

    executeDrawTeams();
  }

  /**
   * Renderiza os cartões das equipes sorteadas.
   */
  function renderTeams() {
    const state = getState();
    const container = document.getElementById('drawnTeamsContainer');
    const reservesCard = document.getElementById('reservesCard');
    const reservesText = document.getElementById('reservesListText');
    if (!container) return;

    container.innerHTML = '';

    if (state.settings.gameMode === 'shuffled_teams') {
      if (state.teams && state.teams.length >= 2) {
        const card = document.createElement('div');
        card.className = 'team-preview-card';
        card.style.gridColumn = '1 / -1';
        card.innerHTML = `
          <h4 style="color: var(--yellow); margin-bottom: 6px;">Modo Equipes Embaralhadas</h4>
          <p class="muted">Neste modo não há equipes fixas. Clique em <strong>Sortear Jogos</strong> abaixo para gerar a sequência de partidas sem repetir parceiros.</p>
        `;
        container.appendChild(card);
      }
      if (reservesCard) reservesCard.hidden = true;
      return;
    }

    state.teams.forEach((team) => {
      const card = document.createElement('div');
      card.className = 'team-preview-card';

      const header = document.createElement('h4');
      const nameInput = document.createElement('input');
      nameInput.type = 'text';
      nameInput.className = 'inline-name-input';
      nameInput.value = team.name;
      nameInput.maxLength = 30;
      nameInput.style.color = 'var(--yellow)';
      nameInput.addEventListener('change', (e) => {
        const val = e.target.value.trim();
        if (val) {
          team.name = val;
          saveState();
          if (App.Scoreboard) App.Scoreboard.render();
          if (App.Ranking) App.Ranking.render();
        }
      });
      header.appendChild(nameInput);

      const ul = document.createElement('ul');
      ul.className = 'team-preview-players';
      team.playerIds.forEach((pid) => {
        const ath = state.athletes.find((a) => a.id === pid);
        const li = document.createElement('li');
        li.textContent = `• ${ath ? ath.name : 'Atleta'}`;
        ul.appendChild(li);
      });

      card.append(header, ul);

      const teamSize = parseInt(state.settings.teamSize, 10) || 2;
      const missing = Math.max(0, teamSize - team.playerIds.length);
      if (missing > 0) {
        const warn = document.createElement('div');
        warn.className = 'team-incomplete-badge';
        warn.innerHTML = `${App.Icons.get('warning', 'ui-icon-red')} Sozinho(a) — precisa de ${missing} reserva`;
        card.appendChild(warn);
      }

      container.appendChild(card);
    });

    if (reservesCard) {
      reservesCard.hidden = true;
    }
  }

  /**
   * Inicializa os controles da aba de Equipes.
   */
  function init() {
    const state = getState();
    const selSize = document.getElementById('selectTeamSize');
    const selMode = document.getElementById('selectGameMode');
    const inpTarget = document.getElementById('inputDefaultTarget');

    if (selSize) {
      selSize.value = String(state.settings.teamSize || 2);
      selSize.addEventListener('change', (e) => {
        state.settings.teamSize = parseInt(e.target.value, 10) || 2;
        saveState();
        renderSetupSummary();
      });
    }

    if (selMode) {
      selMode.value = state.settings.gameMode || 'round_robin';
      selMode.addEventListener('change', (e) => {
        const nextMode = e.target.value;
        state.settings.gameMode = nextMode;
        const hasFinished = (state.tournament?.matches || []).some((m) => m.status === 'finished');
        if (!hasFinished) {
          state.tournament.mode = nextMode;
          state.tournament.active = false;
          state.tournament.gamesDrawn = false;
          state.tournament.started = false;
          state.tournament.matches = [];
          state.tournament.queue = [];
          state.tournament.waitingReturn = null;
          state.tournament.streaks = {};
          state.tournament.shuffleStats = null;
          state.currentMatch = null;
        }
        saveState();
        renderTeams();
        renderSetupSummary();
        if (App.Scoreboard) App.Scoreboard.render();
        if (App.Ranking) App.Ranking.render();
      });
    }

    if (inpTarget) {
      inpTarget.value = String(state.settings.defaultTargetPoints || 12);
      inpTarget.addEventListener('change', (e) => {
        const val = Math.max(1, Math.min(99, parseInt(e.target.value, 10) || 12));
        e.target.value = String(val);
        state.settings.defaultTargetPoints = val;
        saveState();
      });
    }

    document.getElementById('btnDrawTeams')?.addEventListener('click', drawTeams);
    document.getElementById('btnDrawGames')?.addEventListener('click', () => {
      if (App.Tournament) {
        App.Tournament.drawGames();
      }
    });
    document.getElementById('btnBottomStartTournament')?.addEventListener('click', () => {
      if (App.Tournament) {
        App.Tournament.launchGamesWithCountdown();
      }
    });

    renderTeams();
    renderSetupSummary();
  }

  App.Teams = {
    init,
    shuffle,
    drawTeams,
    renderTeams,
    renderSetupSummary
  };
})(window.PlacarApp);
