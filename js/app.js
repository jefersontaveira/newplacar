/**
 * js/app.js
 * Inicialização da aplicação, navegação entre abas e encerramento de sessão ("Novo Dia").
 */

window.PlacarApp = window.PlacarApp || {};

(function (App) {
  const { loadState, getState, saveState, createDefaultState, showToast, showConfirmModal } = App.Storage;

  /**
   * Atualiza o texto e estilo do botão Iniciar Dia / Finalizar Dia.
   */
  function updateDayToggleButton() {
    const btn = document.getElementById('btnDayToggle');
    if (!btn) return;
    const state = getState();
    const isActive = Boolean(state.dayActive || state.teams.length > 0 || state.tournament.active || state.currentMatch);

    if (isActive && !state.dayActive) {
      state.dayActive = true;
      saveState();
    }

    if (state.dayActive) {
      btn.textContent = 'Finalizar Dia';
      btn.className = 'btn btn-sm btn-outline-danger';
    } else {
      btn.textContent = 'Iniciar Dia';
      btn.className = 'btn btn-sm btn-yellow-outline';
    }
  }

  /**
   * Alterna entre Iniciar Dia e Finalizar Dia (sem alert/confirm nativo).
   */
  function toggleDay() {
    const state = getState();
    if (!state.dayActive) {
      state.dayActive = true;
      saveState();
      updateDayToggleButton();
      showToast('Dia iniciado! Marque os atletas e sorteie as equipes.');
      return;
    }

    showConfirmModal({
      badge: 'ENCERRAR DIA',
      title: 'Finalizar o dia?',
      message: 'Isso zera as equipes, partidas e pontos de hoje, mantendo todos os atletas cadastrados.',
      okText: 'Finalizar Dia',
      onConfirm: () => {
        const fresh = createDefaultState();
        fresh.dayActive = false;
        fresh.athletes = state.athletes.map((a) => ({
          ...a,
          pointsToday: 0,
          winsToday: 0
        }));
        fresh.settings = { ...state.settings };

        App.Storage.setState(fresh);
        App.Athletes.render();
        App.Teams.renderTeams();
        App.Teams.renderSetupSummary();
        App.Scoreboard.render();
        App.Ranking.render();
        updateDayToggleButton();
        navigateTo('athletes');
        showToast('Dia finalizado! Equipes e jogos zerados.');
      }
    });
  }

  /**
   * Navega para uma aba específica sem perder o estado da partida em andamento.
   * @param {'scoreboard'|'athletes'|'teams'|'ranking'} tabName
   */
  function navigateTo(tabName, skipSave = false) {
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      const isTarget = panel.id === `tab-${tabName}`;
      panel.classList.toggle('active', isTarget);
      panel.hidden = !isTarget;
    });

    document.querySelectorAll('.nav-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabName);
    });

    const state = getState();
    if (state && state.activeTab !== tabName) {
      state.activeTab = tabName;
      if (!skipSave) saveState();
    }

    if (tabName === 'ranking' && App.Ranking) {
      App.Ranking.render();
    }
    if (tabName === 'teams' && App.Teams) {
      App.Teams.renderSetupSummary();
    }
  }

  /**
   * Inicia um novo dia de jogos: zera partidas, equipes e pontos do dia,
   * mantendo o cadastro permanente e o histórico acumulado dos atletas.
   */
  function startNewDay() {
    toggleDay();
  }

  function init() {
    loadState();

    // Inicializa módulos
    App.Athletes.init();
    App.Teams.init();
    App.Scoreboard.init();
    App.Ranking.init();

    // Navegação inferior
    document.querySelectorAll('.nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        navigateTo(btn.dataset.tab);
      });
    });

    // Atalhos internos (botões com data-goto)
    document.querySelectorAll('[data-goto]').forEach((btn) => {
      btn.addEventListener('click', () => {
        navigateTo(btn.dataset.goto);
      });
    });

    // Botão rápido "Placar" no cabeçalho
    document.getElementById('btnQuickPlacar')?.addEventListener('click', () => {
      navigateTo('scoreboard');
    });

    document.getElementById('btnDayToggle')?.addEventListener('click', toggleDay);

    const savedTab = getState().activeTab || 'scoreboard';
    navigateTo(savedTab, true);
    updateDayToggleButton();
    saveState();
  }

  App.navigateTo = navigateTo;
  App.updateDayToggleButton = updateDayToggleButton;

  document.addEventListener('DOMContentLoaded', init);
})(window.PlacarApp);
