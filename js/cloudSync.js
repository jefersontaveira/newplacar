/**
 * js/cloudSync.js
 * Sincronização gratuita com Google Sheets (via Google Apps Script Web App).
 * Mantém funcionamento offline-first com fila de reenvio quando a internet volta.
 */

window.PlacarApp = window.PlacarApp || {};

(function (App) {
  const CLOUD_CONFIG_KEY = 'placar_cloud_config_v1';
  const DEBOUNCE_MS = 3500;
  const DEFAULT_SCRIPT_URL =
    'https://script.google.com/macros/s/AKfycbx7rW0ZE-9XBrqDPeiOGk7UQuzIErLzLFNt1HMYkMXlPsOSvGb5hnJ_QL8WiXqLwTQ_/exec';
  const DEFAULT_SESSION_CODE = 'quadraup';

  let config = {
    scriptUrl: DEFAULT_SCRIPT_URL,
    sessionCode: DEFAULT_SESSION_CODE,
    autoSync: true,
    lastSyncAt: 0
  };

  let syncTimer = null;
  let isSyncing = false;
  let pendingSync = false;
  let pendingMatchSummary = null;
  let currentStatus = 'unconfigured'; // 'unconfigured' | 'synced' | 'syncing' | 'error'

  function loadConfig() {
    try {
      const raw = localStorage.getItem(CLOUD_CONFIG_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        config = {
          scriptUrl: String(parsed.scriptUrl || '').trim() || DEFAULT_SCRIPT_URL,
          sessionCode: String(parsed.sessionCode || '').trim() || DEFAULT_SESSION_CODE,
          autoSync: parsed.autoSync !== false,
          lastSyncAt: Number(parsed.lastSyncAt) || 0
        };
      }
    } catch (err) {
      console.error('Erro ao ler configuração da planilha:', err);
    }
    currentStatus = config.scriptUrl ? 'synced' : 'unconfigured';
  }

  function saveConfig() {
    try {
      localStorage.setItem(CLOUD_CONFIG_KEY, JSON.stringify(config));
    } catch (err) {
      console.error('Erro ao salvar configuração da planilha:', err);
    }
  }

  function isConfigured() {
    return Boolean(config.scriptUrl && /^https:\/\/script\.google\.com\//i.test(config.scriptUrl));
  }

  function formatTime(ts) {
    if (!ts) return 'Nunca';
    const d = new Date(ts);
    return `${d.toLocaleDateString('pt-BR')} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
  }

  function updateStatusUI(status, customMessage = '') {
    currentStatus = status;

    const headerBtn = document.getElementById('btnCloudSync');
    const dot = document.getElementById('cloudStatusDot');
    if (headerBtn && dot) {
      dot.className = `cloud-dot cloud-dot-${status}`;
      const titles = {
        unconfigured: 'Planilha Google: não configurada',
        synced: `Planilha sincronizada (${formatTime(config.lastSyncAt)})`,
        syncing: 'Sincronizando com a planilha...',
        error: pendingSync ? 'Offline / Pendente de envio' : 'Erro na sincronização com a planilha'
      };
      headerBtn.title = customMessage || titles[status] || 'Planilha Google';
    }

    const modalStatus = document.getElementById('cloudSyncStatusText');
    if (modalStatus) {
      if (customMessage) {
        modalStatus.textContent = customMessage;
      } else if (!isConfigured()) {
        modalStatus.textContent = 'Não configurado. Cole a URL do Apps Script abaixo.';
      } else if (status === 'syncing') {
        modalStatus.textContent = 'Sincronizando com a Planilha Google...';
      } else if (status === 'error') {
        modalStatus.textContent = pendingSync
          ? 'Sem internet no momento. O envio será retomado automaticamente.'
          : 'Falha ao conectar. Verifique a URL e as permissões do Web App.';
      } else {
        modalStatus.textContent = `Conectado (${config.sessionCode}) • Último envio: ${formatTime(config.lastSyncAt)}`;
      }
    }
  }

  /**
   * Agenda sincronização automática em segundo plano.
   * @param {boolean} immediate
   * @param {Object|null} matchSummary
   */
  function scheduleSync(immediate = false, matchSummary = null) {
    if (!isConfigured() || !config.autoSync) return;

    if (matchSummary) {
      pendingMatchSummary = matchSummary;
    }

    if (syncTimer) {
      clearTimeout(syncTimer);
      syncTimer = null;
    }

    if (immediate) {
      pushToCloud(pendingMatchSummary, true);
      pendingMatchSummary = null;
      return;
    }

    syncTimer = setTimeout(() => {
      syncTimer = null;
      const summary = pendingMatchSummary;
      pendingMatchSummary = null;
      pushToCloud(summary, true);
    }, DEBOUNCE_MS);
  }

  /**
   * Envia o estado atual (e opcionalmente o resumo da partida finalizada) para a Planilha Google.
   */
  async function pushToCloud(matchSummary = null, silent = false) {
    if (!isConfigured()) {
      if (!silent) App.Storage.showToast('Configure a URL da Planilha Google primeiro.');
      return false;
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      pendingSync = true;
      updateStatusUI('error');
      if (!silent) App.Storage.showToast('Sem internet. Será enviado quando reconectar.');
      return false;
    }

    if (isSyncing) {
      pendingSync = true;
      if (!silent) App.Storage.showToast('Sincronização em andamento, aguarde um instante...');
      return false;
    }

    isSyncing = true;
    updateStatusUI('syncing');

    try {
      const payload = {
        action: 'saveState',
        session: config.sessionCode || 'quadra1',
        state: App.Storage.getState(),
        matchSummary: matchSummary || null
      };

      // text/plain evita preflight CORS OPTIONS no Google Apps Script
      const res = await fetch(config.scriptUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload)
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const data = await res.json();
      if (!data || data.ok !== true) {
        throw new Error(data?.error || 'Resposta inválida da planilha.');
      }

      config.lastSyncAt = Date.now();
      saveConfig();
      pendingSync = false;
      if (!data.version || data.version < 2) {
        const warnMsg = 'Planilha na versão antiga (v1). No Apps Script: Implantar > Gerenciar implantações > Editar > Nova versão.';
        updateStatusUI('error', warnMsg);
        if (!silent) App.Storage.showToast(warnMsg);
        return false;
      }
      updateStatusUI('synced');
      if (!silent) {
        closeModal();
        App.Storage.showToast('Dados salvos na Planilha Google!');
      }
      return true;
    } catch (err) {
      console.error('Erro ao enviar para Planilha Google:', err);
      pendingSync = true;
      updateStatusUI('error', `Erro: ${err.message || 'verifique a conexão.'}`);
      if (!silent) App.Storage.showToast(`Erro ao enviar: ${err.message || 'verifique a conexão.'}`);
      return false;
    } finally {
      isSyncing = false;
    }
  }

  /**
   * Busca o estado salvo na Planilha Google e restaura neste aparelho.
   */
  async function pullFromCloud() {
    if (!isConfigured()) {
      App.Storage.showToast('Configure a URL da Planilha Google primeiro.');
      return false;
    }

    updateStatusUI('syncing', 'Buscando dados na Planilha Google...');

    try {
      const url = `${config.scriptUrl}?action=load&session=${encodeURIComponent(config.sessionCode || 'quadra1')}&_t=${Date.now()}`;
      const res = await fetch(url, { method: 'GET' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      const data = await res.json();
      if (!data || data.ok !== true) {
        throw new Error(data?.error || 'Erro ao ler planilha.');
      }

      if (!data.found || !data.state) {
        updateStatusUI('synced', `Nenhum dado encontrado para a sessão "${config.sessionCode}".`);
        App.Storage.showToast(`Nenhum dado salvo na sessão "${config.sessionCode}".`);
        return false;
      }

      App.Storage.showConfirmModal({
        badge: 'PLANILHA GOOGLE',
        title: 'Restaurar da planilha?',
        message: `Encontrado backup da sessão "${config.sessionCode}" (${formatTime(data.updatedAt)}). Isso substituirá os dados atuais deste aparelho.`,
        okText: 'Restaurar Agora',
        onConfirm: () => {
          App.Storage.applyRemoteState(data.state);
          if (App.updateDayToggleButton) App.updateDayToggleButton();
          App.Athletes?.render();
          App.Teams?.renderTeams();
          App.Teams?.renderSetupSummary();
          App.Scoreboard?.render();
          App.Ranking?.render();
          config.lastSyncAt = Date.now();
          saveConfig();
          updateStatusUI('synced');
          closeModal();
          App.Storage.showToast('Dados restaurados da Planilha Google!');
        },
        onCancel: () => {
          updateStatusUI('synced');
        }
      });

      return true;
    } catch (err) {
      console.error('Erro ao buscar da Planilha Google:', err);
      updateStatusUI('error');
      App.Storage.showToast('Erro ao buscar dados da planilha.');
      return false;
    }
  }

  /**
   * Testa a conexão com o Web App da Planilha Google.
   */
  async function testConnection() {
    readFormInputs();
    if (!isConfigured()) {
      updateStatusUI('unconfigured', 'Informe uma URL válida do Google Apps Script (https://script.google.com/...).');
      App.Storage.showToast('Cole a URL do Apps Script primeiro.');
      return false;
    }

    updateStatusUI('syncing', 'Testando conexão com a planilha...');
    try {
      const url = `${config.scriptUrl}?action=ping&_t=${Date.now()}`;
      const res = await fetch(url, { method: 'GET' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!data || data.ok !== true) throw new Error(data?.error || 'Falha no ping.');

      saveConfig();
      if (!data.version || data.version < 2) {
        const warnMsg = 'Planilha na versão antiga (v1). No Apps Script: Implantar > Gerenciar implantações > Editar > Nova versão.';
        updateStatusUI('error', warnMsg);
        App.Storage.showToast(warnMsg);
        return false;
      }
      updateStatusUI('synced', data.message || 'Planilha conectada com sucesso!');
      closeModal();
      App.Storage.showToast('Planilha Google conectada!');
      return true;
    } catch (err) {
      console.error('Erro ao testar planilha:', err);
      updateStatusUI('error', 'Não foi possível conectar. Confira se a implantação está como "Qualquer pessoa".');
      App.Storage.showToast('Falha ao conectar na planilha.');
      return false;
    }
  }

  function readFormInputs() {
    const urlInput = document.getElementById('inputCloudScriptUrl');
    const sessionInput = document.getElementById('inputCloudSessionCode');
    const autoChk = document.getElementById('chkCloudAutoSync');

    if (urlInput) config.scriptUrl = urlInput.value.trim() || DEFAULT_SCRIPT_URL;
    if (sessionInput) config.sessionCode = sessionInput.value.trim() || DEFAULT_SESSION_CODE;
    if (autoChk) config.autoSync = Boolean(autoChk.checked);
  }

  function populateFormInputs() {
    const urlInput = document.getElementById('inputCloudScriptUrl');
    const sessionInput = document.getElementById('inputCloudSessionCode');
    const autoChk = document.getElementById('chkCloudAutoSync');

    if (urlInput) urlInput.value = config.scriptUrl;
    if (sessionInput) sessionInput.value = config.sessionCode;
    if (autoChk) autoChk.checked = config.autoSync;
    updateStatusUI(isConfigured() ? currentStatus : 'unconfigured');
  }

  function openModal() {
    const modal = document.getElementById('cloudSyncModal');
    if (!modal) return;
    populateFormInputs();
    modal.hidden = false;
  }

  function closeModal() {
    const modal = document.getElementById('cloudSyncModal');
    if (modal) modal.hidden = true;
  }

  function init() {
    loadConfig();

    document.getElementById('btnCloudSync')?.addEventListener('click', openModal);
    document.getElementById('btnRankingCloudSync')?.addEventListener('click', openModal);
    document.getElementById('btnCloseCloudModal')?.addEventListener('click', closeModal);
    document.getElementById('btnCloseCloudModalX')?.addEventListener('click', closeModal);
    document.getElementById('cloudSyncModal')?.addEventListener('click', (e) => {
      if (e.target?.id === 'cloudSyncModal') closeModal();
    });

    document.getElementById('btnCloudSaveTest')?.addEventListener('click', async () => {
      readFormInputs();
      saveConfig();
      await testConnection();
    });

    document.getElementById('btnCloudPushNow')?.addEventListener('click', () => {
      readFormInputs();
      saveConfig();
      pushToCloud(null, false);
    });

    document.getElementById('btnCloudPullNow')?.addEventListener('click', () => {
      readFormInputs();
      saveConfig();
      pullFromCloud();
    });

    document.getElementById('chkCloudAutoSync')?.addEventListener('change', () => {
      readFormInputs();
      saveConfig();
    });

    window.addEventListener('online', () => {
      if (pendingSync && isConfigured()) {
        const summary = pendingMatchSummary;
        pendingMatchSummary = null;
        pushToCloud(summary, true);
      }
    });

    updateStatusUI(isConfigured() ? 'synced' : 'unconfigured');
  }

  App.CloudSync = {
    init,
    openModal,
    closeModal,
    scheduleSync,
    pushToCloud,
    pullFromCloud,
    testConnection
  };
})(window.PlacarApp);
