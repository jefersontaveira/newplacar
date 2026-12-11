/**
 * js/athletes.js
 * Cadastro persistente de atletas, seletor de presença ("Jogando Hoje") e planilha de pontuação.
 */

window.PlacarApp = window.PlacarApp || {};

(function (App) {
  const { getState, saveState, uid, showToast, showConfirmModal, exportAthletesCsv, importAthletesCsv } = App.Storage;

  /**
   * Adiciona um novo atleta ao cadastro.
   * @param {string} rawName
   */
  function addAthlete(rawName) {
    const name = rawName.trim();
    if (!name) return;

    const state = getState();
    const duplicate = state.athletes.some((a) => a.name.toLowerCase() === name.toLowerCase());
    if (duplicate) {
      showToast(`"${name}" já está cadastrado na planilha.`);
      return;
    }

    state.athletes.push({
      id: uid('ath'),
      name,
      selectedToday: true,
      pointsToday: 0,
      winsToday: 0,
      totalPoints: 0,
      totalWins: 0
    });

    saveState();
    render();
    if (App.Teams) App.Teams.renderSetupSummary();
    showToast(`${name} cadastrado e marcado para hoje!`);
  }

  /**
   * Alterna a marcação "Jogando Hoje" de um atleta.
   * @param {string} athleteId
   * @param {boolean} checked
   */
  function toggleSelectedToday(athleteId, checked) {
    const state = getState();
    const athlete = state.athletes.find((a) => a.id === athleteId);
    if (!athlete) return;
    athlete.selectedToday = checked;
    saveState();
    renderSelectionCount();
    if (App.Teams) App.Teams.renderSetupSummary();
    if (App.Tournament && App.Tournament.refreshShuffledQueue) {
      App.Tournament.refreshShuffledQueue();
    }
    if (App.Scoreboard) App.Scoreboard.render();
  }

  /**
   * Atualiza o nome do atleta direto na planilha.
   * @param {string} athleteId
   * @param {string} newName
   */
  function renameAthlete(athleteId, newName) {
    const trimmed = newName.trim();
    if (!trimmed) {
      render();
      return;
    }
    const state = getState();
    const athlete = state.athletes.find((a) => a.id === athleteId);
    if (!athlete || athlete.name === trimmed) return;

    athlete.name = trimmed;
    saveState();
    if (App.Teams) App.Teams.renderTeams();
    if (App.Scoreboard) App.Scoreboard.render();
    if (App.Ranking) App.Ranking.render();
    showToast('Nome atualizado!');
  }

  /**
   * Remove um atleta do cadastro.
   * @param {string} athleteId
   */
  function removeAthlete(athleteId) {
    const state = getState();
    const athlete = state.athletes.find((a) => a.id === athleteId);
    if (!athlete) return;

    showConfirmModal({
      badge: 'REMOVER ATLETA',
      title: `Remover "${athlete.name}"?`,
      message: 'O atleta será removido da planilha.',
      okText: 'Remover',
      onConfirm: () => {
        state.athletes = state.athletes.filter((a) => a.id !== athleteId);
        saveState();
        render();
        if (App.Teams) App.Teams.renderSetupSummary();
        showToast(`${athlete.name} removido.`);
      }
    });
  }

  /**
   * Marca ou desmarca todos os atletas para o jogo de hoje.
   * @param {boolean} selected
   */
  function setAllSelected(selected) {
    const state = getState();
    if (!state.athletes || state.athletes.length === 0) {
      showToast('Nenhum atleta cadastrado para marcar.');
      return;
    }
    state.athletes.forEach((a) => {
      a.selectedToday = Boolean(selected);
    });
    saveState();
    render();
    if (App.Teams) App.Teams.renderSetupSummary();
    if (App.Tournament && App.Tournament.refreshShuffledQueue) {
      App.Tournament.refreshShuffledQueue();
    }
    if (App.Scoreboard) App.Scoreboard.render();
    showToast(selected ? 'Todos os atletas marcados para hoje!' : 'Todos os atletas desmarcados!');
  }

  /**
   * Retorna os atletas marcados para jogar hoje.
   * @returns {Array}
   */
  function getSelectedAthletes() {
    return getState().athletes.filter((a) => a.selectedToday);
  }

  /**
   * Atualiza o contador de atletas selecionados.
   */
  function renderSelectionCount() {
    const countEl = document.getElementById('selectedCountText');
    if (countEl) {
      countEl.textContent = String(getSelectedAthletes().length);
    }
  }

  /**
   * Renderiza a tabela/planilha de atletas.
   */
  function render() {
    const state = getState();
    const tbody = document.getElementById('athletesTableBody');
    const emptyMsg = document.getElementById('athletesEmptyMsg');
    if (!tbody) return;

    tbody.innerHTML = '';
    renderSelectionCount();

    if (state.athletes.length === 0) {
      if (emptyMsg) emptyMsg.hidden = false;
      return;
    }
    if (emptyMsg) emptyMsg.hidden = true;

    const sorted = [...state.athletes].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

    sorted.forEach((athlete) => {
      const tr = document.createElement('tr');

      // Checkbox Jogando Hoje
      const tdCheck = document.createElement('td');
      tdCheck.className = 'col-ath-check';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.className = 'check-toggle';
      checkbox.checked = Boolean(athlete.selectedToday);
      checkbox.setAttribute('aria-label', `Marcar ${athlete.name} para jogar hoje`);
      checkbox.addEventListener('change', (e) => toggleSelectedToday(athlete.id, e.target.checked));
      tdCheck.appendChild(checkbox);

      // Nome editável
      const tdName = document.createElement('td');
      tdName.className = 'col-ath-name';
      const nameInput = document.createElement('input');
      nameInput.type = 'text';
      nameInput.className = 'inline-name-input';
      nameInput.value = athlete.name;
      nameInput.maxLength = 40;
      nameInput.setAttribute('aria-label', `Nome do atleta ${athlete.name}`);
      nameInput.addEventListener('change', (e) => renameAthlete(athlete.id, e.target.value));
      tdName.appendChild(nameInput);

      // Pontos Hoje
      const tdPtsToday = document.createElement('td');
      tdPtsToday.className = 'num col-ath-stat';
      tdPtsToday.textContent = String(athlete.pointsToday || 0);

      // Pontos Totais
      const tdPtsTotal = document.createElement('td');
      tdPtsTotal.className = 'num col-ath-stat';
      tdPtsTotal.textContent = String(athlete.totalPoints || 0);

      // Vitórias Totais
      const tdWins = document.createElement('td');
      tdWins.className = 'num col-ath-stat';
      tdWins.textContent = String(athlete.totalWins || 0);

      // Ações
      const tdActions = document.createElement('td');
      tdActions.className = 'col-ath-actions';
      const btnDel = document.createElement('button');
      btnDel.type = 'button';
      btnDel.className = 'btn btn-xs btn-outline-danger';
      btnDel.textContent = 'Excluir';
      btnDel.addEventListener('click', () => removeAthlete(athlete.id));
      tdActions.appendChild(btnDel);

      // Linha compacta de estatísticas para mobile (sem corte horizontal)
      const tdMobileStats = document.createElement('td');
      tdMobileStats.className = 'col-ath-mobile-stats';
      tdMobileStats.innerHTML = `
        <span>Pts Hoje: <strong style="color:var(--yellow);">${athlete.pointsToday || 0}</strong></span>
        <span>Total: <strong>${athlete.totalPoints || 0}</strong></span>
        <span>Vitórias: <strong>${athlete.totalWins || 0}</strong></span>
      `;

      tr.append(tdCheck, tdName, tdPtsToday, tdPtsTotal, tdWins, tdActions, tdMobileStats);
      tbody.appendChild(tr);
    });
  }

  /**
   * Inicializa os eventos da aba de Atletas.
   */
  function init() {
    const form = document.getElementById('formAddAthlete');
    const input = document.getElementById('inputAthleteName');
    if (form && input) {
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        addAthlete(input.value);
        input.value = '';
        input.focus();
      });
    }

    document.getElementById('btnSelectAllAthletes')?.addEventListener('click', () => setAllSelected(true));
    document.getElementById('btnClearAllAthletes')?.addEventListener('click', () => setAllSelected(false));
    document.getElementById('btnExportCsv')?.addEventListener('click', exportAthletesCsv);
    document.getElementById('btnAthletesGoToTeams')?.addEventListener('click', () => {
      if (App.navigateTo) App.navigateTo('teams');
    });

    const importInput = document.getElementById('inputImportCsv');
    if (importInput) {
      importInput.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          const count = importAthletesCsv(String(reader.result || ''));
          render();
          if (App.Teams) App.Teams.renderSetupSummary();
          showToast(`${count} atleta(s) importado(s) da planilha!`);
          importInput.value = '';
        };
        reader.readAsText(file, 'UTF-8');
      });
    }

    render();
  }

  App.Athletes = {
    init,
    render,
    getSelectedAthletes,
    renderSelectionCount
  };
})(window.PlacarApp);
