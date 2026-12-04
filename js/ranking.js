/**
 * js/ranking.js
 * Classificação das equipes, pontuação individual e exportação oficial em PDF / Backup JSON.
 */

window.PlacarApp = window.PlacarApp || {};

(function (App) {
  const { getState, exportBackupJson, restoreBackupJson, showToast } = App.Storage;

  /**
   * Renderiza a tabela de classificação das equipes.
   */
  function renderTeamRanking() {
    const state = getState();
    const tbody = document.getElementById('teamRankingBody');
    const emptyEl = document.getElementById('teamRankingEmpty');
    const modeText = document.getElementById('rankingModeText');
    if (!tbody) return;

    tbody.innerHTML = '';

    if (modeText) {
      modeText.textContent =
        state.tournament.mode === 'round_robin' ? 'Todos contra Todos' : 'Rei da Quadra (A Volta)';
    }

    if (!state.teams || state.teams.length === 0) {
      if (emptyEl) emptyEl.hidden = false;
      return;
    }
    if (emptyEl) emptyEl.hidden = true;

    const sorted = [...state.teams].sort((a, b) => {
      if (b.wins !== a.wins) return b.wins - a.wins;
      const saldoA = (a.pointsFor || 0) - (a.pointsAgainst || 0);
      const saldoB = (b.pointsFor || 0) - (b.pointsAgainst || 0);
      if (saldoB !== saldoA) return saldoB - saldoA;
      return (b.pointsFor || 0) - (a.pointsFor || 0);
    });

    sorted.forEach((team, idx) => {
      const saldo = (team.pointsFor || 0) - (team.pointsAgainst || 0);
      const playerNames = team.playerIds
        .map((pid) => state.athletes.find((a) => a.id === pid)?.name || 'Atleta')
        .join(' / ');

      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td><strong>${idx + 1}º</strong></td>
        <td>
          <div><strong>${team.name}</strong></div>
          <div class="muted" style="font-size:0.78rem;">${playerNames}</div>
        </td>
        <td class="num">${team.played || 0}</td>
        <td class="num" style="color: var(--yellow); font-weight: 700;">${team.wins || 0}</td>
        <td class="num">${team.losses || 0}</td>
        <td class="num">${team.pointsFor || 0}</td>
        <td class="num">${team.pointsAgainst || 0}</td>
        <td class="num">${saldo >= 0 ? `+${saldo}` : saldo}</td>
      `;
      tbody.appendChild(tr);
    });
  }

  /**
   * Renderiza a classificação individual de pontuação dos atletas.
   */
  function renderPlayerRanking() {
    const state = getState();
    const tbody = document.getElementById('playerRankingBody');
    const emptyEl = document.getElementById('playerRankingEmpty');
    if (!tbody) return;

    tbody.innerHTML = '';

    const activeAthletes = state.athletes.filter(
      (a) => a.selectedToday || (a.pointsToday || 0) > 0 || (a.winsToday || 0) > 0
    );

    if (activeAthletes.length === 0) {
      if (emptyEl) emptyEl.hidden = false;
      return;
    }
    if (emptyEl) emptyEl.hidden = true;

    const sorted = [...activeAthletes].sort((a, b) => {
      if ((b.pointsToday || 0) !== (a.pointsToday || 0)) {
        return (b.pointsToday || 0) - (a.pointsToday || 0);
      }
      return (b.winsToday || 0) - (a.winsToday || 0);
    });

    sorted.forEach((ath, idx) => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td><strong>${idx + 1}º</strong></td>
        <td><strong>${ath.name}</strong></td>
        <td class="num" style="color: var(--yellow); font-weight: 700;">${ath.pointsToday || 0}</td>
        <td class="num">${ath.winsToday || 0}</td>
        <td class="num">${ath.totalPoints || 0}</td>
      `;
      tbody.appendChild(tr);
    });
  }

  /**
   * Prepara e dispara a exportação em PDF via layout dedicado de impressão.
   */
  function exportPdf() {
    const state = getState();
    const dateEl = document.getElementById('printMetaDate');
    if (dateEl) {
      const now = new Date();
      dateEl.textContent = `Gerado em ${now.toLocaleDateString('pt-BR')} às ${now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} • Modo: ${state.tournament.mode === 'round_robin' ? 'Todos contra Todos' : 'Rei da Quadra (A Volta)'}`;
    }

    const printMatchesList = document.getElementById('printMatchesList');
    const printMatchesCard = document.getElementById('printMatchesCard');
    if (printMatchesList && printMatchesCard) {
      const finished = (state.tournament.matches || []).filter((m) => m.status === 'finished');
      if (finished.length === 0) {
        printMatchesCard.style.display = 'none';
      } else {
        printMatchesCard.style.display = 'block';
        printMatchesList.innerHTML = finished
          .map((m) => {
            const tA = state.teams.find((t) => t.id === m.teamAId)?.name || 'Equipe A';
            const tB = state.teams.find((t) => t.id === m.teamBId)?.name || 'Equipe B';
            const win = state.teams.find((t) => t.id === m.winnerId)?.name || '';
            return `<div class="print-match-row"><span>Partida #${m.matchNumber}: ${tA} ${m.scoreA} × ${m.scoreB} ${tB}</span><strong>Vencedor: ${win}</strong></div>`;
          })
          .join('');
      }
    }

    window.print();
  }

  function render() {
    renderTeamRanking();
    renderPlayerRanking();
  }

  function init() {
    document.getElementById('btnExportPdf')?.addEventListener('click', exportPdf);
    document.getElementById('btnBackupJson')?.addEventListener('click', exportBackupJson);

    const restoreInput = document.getElementById('inputRestoreJson');
    if (restoreInput) {
      restoreInput.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            restoreBackupJson(String(reader.result || ''));
            App.Athletes.render();
            App.Teams.renderTeams();
            App.Teams.renderSetupSummary();
            App.Scoreboard.render();
            render();
            showToast('Backup restaurado com sucesso!');
          } catch (err) {
            console.error(err);
            showToast('Erro: arquivo JSON inválido.');
          }
          restoreInput.value = '';
        };
        reader.readAsText(file, 'UTF-8');
      });
    }

    render();
  }

  App.Ranking = {
    init,
    render,
    exportPdf
  };
})(window.PlacarApp);
