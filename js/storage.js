/**
 * js/storage.js
 * Gerenciamento de estado global, cache automático (localStorage) e importação/exportação CSV e JSON.
 */

window.PlacarApp = window.PlacarApp || {};

(function (App) {
  const STORAGE_KEY = 'placar_app_state_v1';

  /**
   * Retorna o estado inicial padrão do sistema.
   * @returns {Object}
   */
  function createDefaultState() {
    return {
      dayActive: false,
      dayStartedAt: null,
      activeTab: 'scoreboard',
      athletes: [],
      settings: {
        teamSize: 2,
        gameMode: 'round_robin', // 'round_robin' | 'king_volta'
        defaultTargetPoints: 12,
        soundEnabled: true
      },
      teams: [],
      reserves: [],
      tournament: {
        active: false,
        mode: 'round_robin',
        matches: [], // Histórico e jogos gerados (round_robin) ou finalizados (king_volta)
        queue: [], // Fila de IDs de equipes (king_volta)
        waitingReturn: null, // { teamId, waitRemaining } para regra "A Volta"
        streaks: {}, // { [teamId]: number }
        matchCounter: 0
      },
      currentMatch: null
      /*
        Estrutura de currentMatch:
        {
          id, matchNumber, teamAId, teamBId,
          scoreA, scoreB, targetPoints,
          playerPoints: { [athleteId]: number },
          pointHistory: [{ side: 'A'|'B', athleteId: string|null }]
        }
      */
    };
  }

  /** @type {Object} */
  let state = createDefaultState();

  /**
   * Carrega o estado salvo no localStorage com mesclagem segura.
   */
  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        state = createDefaultState();
        return state;
      }
      const parsed = JSON.parse(raw);
      const defaults = createDefaultState();
      state = {
        ...defaults,
        ...parsed,
        settings: { ...defaults.settings, ...(parsed.settings || {}) },
        tournament: { ...defaults.tournament, ...(parsed.tournament || {}) }
      };
      return state;
    } catch (err) {
      console.error('Erro ao carregar cache do localStorage:', err);
      showToast('Aviso: não foi possível ler o cache anterior.');
      state = createDefaultState();
      return state;
    }
  }

  /**
   * Persiste imediatamente o estado atual no localStorage.
   */
  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      const statusEl = document.getElementById('sessionStatusText');
      if (statusEl) {
        const now = new Date();
        const hh = String(now.getHours()).padStart(2, '0');
        const mm = String(now.getMinutes()).padStart(2, '0');
        statusEl.textContent = `Salvo às ${hh}:${mm}`;
      }
    } catch (err) {
      console.error('Erro ao salvar no localStorage:', err);
      showToast('Erro ao salvar dados no cache do navegador.');
    }
  }

  function getState() {
    return state;
  }

  function setState(newState) {
    state = newState;
    saveState();
  }

  /**
   * Gera um ID único curto.
   * @param {string} prefix
   * @returns {string}
   */
  function uid(prefix = 'id') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  /**
   * Exibe uma mensagem temporária (toast).
   * @param {string} message
   */
  let toastTimer = null;
  function showToast(message) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = message;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.hidden = true;
    }, 3200);
  }

  /**
   * Dispara o download de um arquivo de texto (CSV ou JSON).
   * @param {string} filename
   * @param {string} content
   * @param {string} mimeType
   */
  function downloadFile(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  /**
   * Exporta a planilha de atletas em formato CSV (compatível com Excel/Google Sheets).
   */
  function exportAthletesCsv() {
    const header = ['Nome', 'JogandoHoje', 'PontosHoje', 'VitoriasHoje', 'PontosTotal', 'VitoriasTotal'];
    const rows = state.athletes.map((a) => [
      `"${String(a.name).replace(/"/g, '""')}"`,
      a.selectedToday ? 'SIM' : 'NAO',
      a.pointsToday || 0,
      a.winsToday || 0,
      a.totalPoints || 0,
      a.totalWins || 0
    ]);
    const csv = '\uFEFF' + [header.join(';'), ...rows.map((r) => r.join(';'))].join('\n');
    const dateStr = new Date().toISOString().slice(0, 10);
    downloadFile(`placar-atletas-${dateStr}.csv`, csv, 'text/csv;charset=utf-8;');
    showToast('Planilha CSV exportada!');
  }

  /**
   * Importa atletas a partir de um arquivo CSV (separado por ; ou ,).
   * @param {string} csvText
   * @returns {number} Quantidade de atletas adicionados ou atualizados
   */
  function importAthletesCsv(csvText) {
    const lines = csvText
      .replace(/^\uFEFF/, '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    if (lines.length === 0) return 0;

    let count = 0;
    const sep = lines[0].includes(';') ? ';' : ',';

    lines.forEach((line, idx) => {
      const cols = line.split(sep).map((c) => c.replace(/^"|"$/g, '').replace(/""/g, '"').trim());
      if (!cols[0]) return;
      // Pula cabeçalho comum
      if (idx === 0 && /^(nome|atleta|name)$/i.test(cols[0])) return;

      const name = cols[0];
      const existing = state.athletes.find((a) => a.name.toLowerCase() === name.toLowerCase());
      const selectedToday = cols[1] ? /^(sim|s|1|true|yes)$/i.test(cols[1]) : true;
      const pointsToday = parseInt(cols[2], 10) || 0;
      const winsToday = parseInt(cols[3], 10) || 0;
      const totalPoints = parseInt(cols[4], 10) || pointsToday;
      const totalWins = parseInt(cols[5], 10) || winsToday;

      if (existing) {
        existing.selectedToday = selectedToday;
        if (!Number.isNaN(parseInt(cols[4], 10))) existing.totalPoints = totalPoints;
        if (!Number.isNaN(parseInt(cols[5], 10))) existing.totalWins = totalWins;
      } else {
        state.athletes.push({
          id: uid('ath'),
          name,
          selectedToday,
          pointsToday,
          winsToday,
          totalPoints,
          totalWins
        });
      }
      count += 1;
    });

    saveState();
    return count;
  }

  /**
   * Exporta backup completo em JSON.
   */
  function exportBackupJson() {
    const dateStr = new Date().toISOString().slice(0, 10);
    downloadFile(`placar-backup-${dateStr}.json`, JSON.stringify(state, null, 2), 'application/json');
    showToast('Backup JSON baixado!');
  }

  /**
   * Restaura backup completo de JSON.
   * @param {string} jsonText
   */
  function restoreBackupJson(jsonText) {
    const parsed = JSON.parse(jsonText);
    if (!parsed || !Array.isArray(parsed.athletes)) {
      throw new Error('Arquivo de backup inválido.');
    }
    const defaults = createDefaultState();
    state = {
      ...defaults,
      ...parsed,
      settings: { ...defaults.settings, ...(parsed.settings || {}) },
      tournament: { ...defaults.tournament, ...(parsed.tournament || {}) }
    };
    saveState();
  }

  /**
   * Exibe um modal de confirmação interno (substitui confirm/alert nativos do navegador).
   * @param {{ title: string, message: string, okText?: string, badge?: string, onConfirm: Function }} opts
   */
  function showConfirmModal({ title, message, okText = 'Confirmar', badge = 'CONFIRMAR', onConfirm, onCancel }) {
    const modal = document.getElementById('confirmModal');
    if (!modal) return;
    document.getElementById('confirmModalBadge').textContent = badge;
    document.getElementById('confirmModalTitle').textContent = title;
    document.getElementById('confirmModalMessage').textContent = message;

    const btnOk = document.getElementById('btnConfirmOk');
    const btnCancel = document.getElementById('btnConfirmCancel');
    btnOk.textContent = okText;

    const close = () => {
      modal.hidden = true;
    };

    btnOk.onclick = () => {
      close();
      if (typeof onConfirm === 'function') onConfirm();
    };
    btnCancel.onclick = () => {
      close();
      if (typeof onCancel === 'function') onCancel();
    };

    modal.hidden = false;
  }

  App.Storage = {
    loadState,
    saveState,
    getState,
    setState,
    createDefaultState,
    uid,
    showToast,
    showConfirmModal,
    exportAthletesCsv,
    importAthletesCsv,
    exportBackupJson,
    restoreBackupJson
  };
})(window.PlacarApp);
