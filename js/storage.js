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
        gameMode: 'round_robin', // 'round_robin' | 'king_volta' | 'shuffled_teams'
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

  const ICON_PATHS = {
    trophy:
      '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>',
    star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
    flame:
      '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>',
    shuffle:
      '<polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/><polyline points="21 16 21 21 16 21"/><line x1="15" y1="15" x2="21" y2="21"/><line x1="4" y1="4" x2="9" y2="9"/>',
    refresh:
      '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
    warning:
      '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
    volumeOn:
      '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>',
    volumeOff:
      '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="22" y1="9" x2="16" y2="15"/><line x1="16" y1="9" x2="22" y2="15"/>',
    play: '<polygon points="6 4 20 12 6 20 6 4"/>'
  };

  /**
   * Retorna SVG inline estilizado com as cores do sistema.
   * @param {string} name
   * @param {string} extraClass
   * @returns {string}
   */
  function getIconSvg(name, extraClass = '') {
    const body = ICON_PATHS[name] || '';
    const cls = extraClass ? `ui-icon ${extraClass}` : 'ui-icon';
    return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  }

  App.Icons = {
    get: getIconSvg
  };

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
