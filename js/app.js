/**
 * js/app.js
 * Inicialização da aplicação, navegação entre abas e encerramento de sessão ("Novo Dia").
 */

window.PlacarApp = window.PlacarApp || {};

(function (App) {
  const { loadState, recoverFromIndexedDbIfNeeded, getState, saveState, createDefaultState, showToast, showConfirmModal } = App.Storage;

  const AUTO_FINISH_MS = 20 * 60 * 60 * 1000; // 20 horas

  /**
   * Executa a finalização do dia, zerando equipes e jogos de hoje e mantendo atletas/totais.
   * @param {string} toastMsg
   */
  function finalizeDaySession(toastMsg = 'Dia finalizado! Equipes e jogos zerados.') {
    const state = getState();
    const fresh = createDefaultState();
    fresh.dayActive = false;
    fresh.dayStartedAt = null;
    fresh.activeTab = state.activeTab || 'athletes';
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
    showToast(toastMsg);
  }

  /**
   * Verifica se o dia está ativo há 20 horas ou mais e finaliza automaticamente.
   */
  function checkAutoFinalizeDay() {
    const state = getState();
    if (state.dayActive && state.dayStartedAt && Date.now() - state.dayStartedAt >= AUTO_FINISH_MS) {
      finalizeDaySession('Dia finalizado automaticamente após 20 horas.');
    }
  }

  /**
   * Atualiza o texto e estilo do botão Iniciar Dia / Finalizar Dia.
   */
  function updateDayToggleButton() {
    const btn = document.getElementById('btnDayToggle');
    if (!btn) return;
    const state = getState();
    const isActive = Boolean(
      state.dayActive ||
        state.teams.length > 0 ||
        state.tournament.active ||
        (state.tournament.matches && state.tournament.matches.length > 0) ||
        state.currentMatch
    );

    if (isActive && !state.dayActive) {
      state.dayActive = true;
      if (!state.dayStartedAt) state.dayStartedAt = Date.now();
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
      state.dayStartedAt = Date.now();
      saveState({ immediateCloud: true });
      updateDayToggleButton();
      showToast('Dia iniciado! Marque os atletas e sorteie as equipes.');
      return;
    }

    showConfirmModal({
      badge: 'ENCERRAR DIA',
      title: 'Finalizar o dia?',
      message: 'Isso zera as equipes, partidas e pontos de hoje, mantendo todos os atletas cadastrados.',
      extraText: 'Exportar PDF do Ranking',
      onExtra: () => {
        if (App.Ranking) {
          App.Ranking.render();
          App.Ranking.exportPdf();
        }
      },
      okText: 'Finalizar Dia',
      onConfirm: () => finalizeDaySession('Dia finalizado! Equipes e jogos zerados.')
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

  let audioCtx = null;
  let audioUnlocked = false;

  /**
   * Desbloqueia o AudioContext no iOS Safari no primeiro toque na tela.
   */
  function unlockIOSAudio() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
      if (!audioUnlocked) {
        const buffer = audioCtx.createBuffer(1, 1, 22050);
        const source = audioCtx.createBufferSource();
        source.buffer = buffer;
        source.connect(audioCtx.destination);
        source.start(0);
        audioUnlocked = true;
      }
    } catch (_) {
      // Ignora caso áudio não seja suportado
    }
  }

  /**
   * Toca um som curto via Web Audio API a cada interação com botões.
   * @param {'point'|'minus'|'click'} kind
   */
  function playInteractionSound(kind = 'click') {
    try {
      const state = getState();
      if (state.settings && state.settings.soundEnabled === false) return;
      unlockIOSAudio();
      if (!audioCtx) return;

      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.connect(gain);
      gain.connect(audioCtx.destination);

      if (kind === 'point') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(620, now);
        osc.frequency.exponentialRampToValueAtTime(920, now + 0.06);
        gain.gain.setValueAtTime(0.22, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
        osc.start(now);
        osc.stop(now + 0.09);
      } else if (kind === 'minus') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(420, now);
        osc.frequency.exponentialRampToValueAtTime(280, now + 0.06);
        gain.gain.setValueAtTime(0.18, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
        osc.start(now);
        osc.stop(now + 0.08);
      } else {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(520, now);
        gain.gain.setValueAtTime(0.14, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
        osc.start(now);
        osc.stop(now + 0.05);
      }
    } catch (_) {
      // Ignora caso áudio não seja suportado
    }
  }

  function updateSoundToggleButton() {
    const btn = document.getElementById('btnSoundToggle');
    if (!btn) return;
    const state = getState();
    const enabled = state.settings?.soundEnabled !== false;
    btn.innerHTML = enabled
      ? App.Icons.get('volumeOn', 'ui-icon-yellow')
      : App.Icons.get('volumeOff');
    btn.title = enabled ? 'Som ativado (clique para silenciar)' : 'Som desativado (clique para ativar)';
    btn.style.opacity = enabled ? '1' : '0.6';
  }

  function toggleSound() {
    const state = getState();
    const currentlyEnabled = state.settings?.soundEnabled !== false;
    state.settings.soundEnabled = !currentlyEnabled;
    saveState();
    updateSoundToggleButton();
    if (state.settings.soundEnabled) {
      playInteractionSound('click');
      showToast('Som dos cliques ativado.');
    } else {
      showToast('Som dos cliques desativado.');
    }
  }

  function setupButtonSounds() {
    document.addEventListener('touchstart', unlockIOSAudio, { once: true, passive: true });
    document.addEventListener('pointerdown', unlockIOSAudio, { once: true, passive: true });

    document.addEventListener('click', (e) => {
      const target = e.target.closest('button, .btn, .nav-btn, .btn-point, .file-btn, .check-toggle');
      if (!target || target.disabled) return;

      if (
        target.classList.contains('btn-point-plus-a') ||
        target.classList.contains('btn-point-plus-b') ||
        target.id === 'btnTeamAPlus' ||
        target.id === 'btnTeamBPlus' ||
        target.id === 'fsBtnTeamAPlus' ||
        target.id === 'fsBtnTeamBPlus'
      ) {
        playInteractionSound('point');
      } else if (
        target.classList.contains('btn-point-minus') ||
        target.id === 'btnTeamAMinus' ||
        target.id === 'btnTeamBMinus' ||
        target.id === 'fsBtnTeamAMinus' ||
        target.id === 'fsBtnTeamBMinus' ||
        target.id === 'btnUndoPoint' ||
        target.id === 'btnFsUndo'
      ) {
        playInteractionSound('minus');
      } else {
        playInteractionSound('click');
      }
    });
  }

  let wakeLockSentinel = null;

  /**
   * Mantém a tela do celular acesa durante os jogos usando a Screen Wake Lock API.
   */
  async function requestScreenWakeLock() {
    try {
      if (!('wakeLock' in navigator) || document.hidden) return;
      if (wakeLockSentinel && !wakeLockSentinel.released) return;
      wakeLockSentinel = await navigator.wakeLock.request('screen');
      wakeLockSentinel.addEventListener('release', () => {
        wakeLockSentinel = null;
      });
    } catch (_) {
      // Navegador/bateria pode bloquear Wake Lock silenciosamente
    }
  }

  /**
   * Bloqueia zoom por duplo-toque rápido e gestos de pinça no celular (iOS/Android).
   */
  function setupZoomLock() {
    document.addEventListener(
      'gesturestart',
      (e) => {
        e.preventDefault();
      },
      { passive: false }
    );

    let lastTouchEnd = 0;
    document.addEventListener(
      'touchend',
      (e) => {
        const tag = e.target?.tagName;
        if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
        const now = Date.now();
        if (now - lastTouchEnd <= 300) {
          e.preventDefault();
        }
        lastTouchEnd = now;
      },
      { passive: false }
    );
  }

  let deferredInstallPrompt = null;

  /**
   * Registra o Service Worker e configura o botão de instalar atalho (PWA).
   */
  function setupPwaInstall() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }

    const btnInstall = document.getElementById('btnInstallApp');
    if (!btnInstall) return;

    const isStandalone =
      window.matchMedia?.('(display-mode: standalone)')?.matches ||
      window.navigator.standalone === true;

    if (isStandalone) {
      btnInstall.hidden = true;
      return;
    }

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      btnInstall.hidden = false;
    });

    window.addEventListener('appinstalled', () => {
      deferredInstallPrompt = null;
      btnInstall.hidden = true;
      showToast('Atalho do Placar adicionado à tela inicial!');
    });

    btnInstall.addEventListener('click', async () => {
      if (deferredInstallPrompt) {
        deferredInstallPrompt.prompt();
        const result = await deferredInstallPrompt.userChoice.catch(() => null);
        if (result?.outcome === 'accepted') {
          btnInstall.hidden = true;
        }
        deferredInstallPrompt = null;
        return;
      }

      const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent || '');
      const instructions = isIos
        ? 'No Safari, toque no botão Compartilhar (quadrado com seta para cima) e depois em "Adicionar à Tela de Início".'
        : 'No menu do navegador (⋮), toque em "Instalar aplicativo" ou "Adicionar à tela inicial".';

      showConfirmModal({
        badge: 'ATALHO DO APP',
        title: 'Adicionar à tela inicial',
        message: instructions,
        okText: 'Entendi',
        onConfirm: () => {}
      });
    });
  }

  function init() {
    loadState();
    setupZoomLock();
    setupButtonSounds();
    setupPwaInstall();

    // Inicializa módulos
    App.Athletes.init();
    App.Teams.init();
    App.Scoreboard.init();
    App.Ranking.init();
    App.CloudSync?.init();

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
    document.getElementById('btnSoundToggle')?.addEventListener('click', toggleSound);

    const savedTab = getState().activeTab || 'scoreboard';
    navigateTo(savedTab, true);
    updateDayToggleButton();
    updateSoundToggleButton();
    checkAutoFinalizeDay();
    setInterval(checkAutoFinalizeDay, 60 * 1000);
    requestScreenWakeLock();
    document.addEventListener('touchstart', requestScreenWakeLock, { passive: true });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        checkAutoFinalizeDay();
        requestScreenWakeLock();
      }
    });
    saveState({ skipCloud: true });

    // Verifica recuperação assíncrona via IndexedDB caso localStorage estivesse vazio/corrompido
    if (typeof recoverFromIndexedDbIfNeeded === 'function') {
      recoverFromIndexedDbIfNeeded().then((recovered) => {
        if (!recovered) return;
        updateDayToggleButton();
        App.Athletes.render();
        App.Teams.renderTeams();
        App.Teams.renderSetupSummary();
        App.Scoreboard.render();
        App.Ranking.render();
      });
    }
  }

  App.navigateTo = navigateTo;
  App.updateDayToggleButton = updateDayToggleButton;

  document.addEventListener('DOMContentLoaded', init);
})(window.PlacarApp);
