
const SHEET_STATE = 'Estado_Atual';
const SHEET_ATHLETES = 'Atletas';
const SHEET_HISTORY = 'Historico_Partidas';
const SHEET_PLAYER_RANKING = 'Ranking_Individual';
const SHEET_TEAM_RANKING = 'Ranking_Equipes';
const CHUNK_SIZE = 45000; // Limite seguro abaixo dos 50.000 caracteres por célula

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function getOrCreateSheet(ss, name, headers) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
  }
  return sheet;
}

function splitChunks(str, size) {
  const chunks = [];
  for (let i = 0; i < str.length; i += size) {
    chunks.push(str.slice(i, i + size));
  }
  return chunks.length ? chunks : [''];
}

function replaceSessionRows(sheet, session, newRows) {
  const data = sheet.getDataRange().getValues();
  const kept = [];
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]).trim() !== session) {
      kept.push(data[i]);
    }
  }
  const allRows = kept.concat(newRows);
  const lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    sheet.getRange(2, 1, lastRow - 1, sheet.getLastColumn()).clearContent();
  }
  if (allRows.length > 0) {
    sheet.getRange(2, 1, allRows.length, allRows[0].length).setValues(allRows);
  }
}

function syncRankingSheets(ss, session, state, nowStr) {
  const athletes = Array.isArray(state.athletes) ? state.athletes : [];
  const athleteMap = {};
  athletes.forEach(function (a) {
    athleteMap[a.id] = a.name || 'Atleta';
  });

  // 0. Lista completa de Atletas (ordem alfabética)
  const athletesSheet = getOrCreateSheet(ss, SHEET_ATHLETES, [
    'Sessao',
    'Atleta',
    'JogandoHoje',
    'PontosHoje',
    'VitoriasHoje',
    'PontosTotal',
    'VitoriasTotal',
    'AtualizadoEm'
  ]);

  const alphaAthletes = athletes.slice().sort(function (a, b) {
    return String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR');
  });

  const athleteRows = alphaAthletes.map(function (a) {
    return [
      session,
      a.name || 'Atleta',
      a.selectedToday ? 'SIM' : 'NAO',
      a.pointsToday || 0,
      a.winsToday || 0,
      a.totalPoints || 0,
      a.totalWins || 0,
      nowStr
    ];
  });
  replaceSessionRows(athletesSheet, session, athleteRows);

  // 1. Ranking Individual
  const playerSheet = getOrCreateSheet(ss, SHEET_PLAYER_RANKING, [
    'Sessao',
    'Posicao',
    'Atleta',
    'JogandoHoje',
    'PontosHoje',
    'VitoriasHoje',
    'PontosAcumulados',
    'VitoriasAcumuladas',
    'AtualizadoEm'
  ]);

  const sortedAthletes = athletes.slice().sort(function (a, b) {
    const ptDiff = (b.pointsToday || 0) - (a.pointsToday || 0);
    if (ptDiff !== 0) return ptDiff;
    const wDiff = (b.winsToday || 0) - (a.winsToday || 0);
    if (wDiff !== 0) return wDiff;
    return (b.totalPoints || 0) - (a.totalPoints || 0);
  });

  const playerRows = sortedAthletes.map(function (a, idx) {
    return [
      session,
      idx + 1,
      a.name || 'Atleta',
      a.selectedToday ? 'SIM' : 'NAO',
      a.pointsToday || 0,
      a.winsToday || 0,
      a.totalPoints || 0,
      a.totalWins || 0,
      nowStr
    ];
  });
  replaceSessionRows(playerSheet, session, playerRows);

  // 2. Ranking das Equipes (quando não for apenas embaralhado sem histórico de equipes)
  const teams = Array.isArray(state.teams) ? state.teams : [];
  const isShuffled = state.tournament && state.tournament.mode === 'shuffled_teams';
  const teamSheet = getOrCreateSheet(ss, SHEET_TEAM_RANKING, [
    'Sessao',
    'Posicao',
    'Equipe',
    'Jogadores',
    'Jogos',
    'Vitorias',
    'Derrotas',
    'PontosPro',
    'PontosContra',
    'Saldo',
    'AtualizadoEm'
  ]);

  if (!isShuffled && teams.length > 0) {
    const sortedTeams = teams.slice().sort(function (a, b) {
      const wDiff = (b.wins || 0) - (a.wins || 0);
      if (wDiff !== 0) return wDiff;
      const saldoA = (a.pointsFor || 0) - (a.pointsAgainst || 0);
      const saldoB = (b.pointsFor || 0) - (b.pointsAgainst || 0);
      if (saldoB !== saldoA) return saldoB - saldoA;
      return (b.pointsFor || 0) - (a.pointsFor || 0);
    });

    const teamRows = sortedTeams.map(function (t, idx) {
      const pNames = Array.isArray(t.playerIds)
        ? t.playerIds.map(function (pid) { return athleteMap[pid] || 'Atleta'; }).join(' / ')
        : '';
      const pf = t.pointsFor || 0;
      const pa = t.pointsAgainst || 0;
      return [
        session,
        idx + 1,
        t.name || 'Equipe',
        pNames,
        t.played || 0,
        t.wins || 0,
        t.losses || 0,
        pf,
        pa,
        pf - pa,
        nowStr
      ];
    });
    replaceSessionRows(teamSheet, session, teamRows);
  } else {
    replaceSessionRows(teamSheet, session, []);
  }

  // 3. Backfill de partidas finalizadas no Historico_Partidas (ao clicar "Enviar Agora" ou reconectar)
  const matches = (state.tournament && Array.isArray(state.tournament.matches))
    ? state.tournament.matches.filter(function (m) { return m && m.status === 'finished'; })
    : [];
  if (matches.length > 0) {
    const histSheet = getOrCreateSheet(ss, SHEET_HISTORY, [
      'DataHora',
      'Sessao',
      'Partida',
      'Modo',
      'EquipeA',
      'PlacarA',
      'EquipeB',
      'PlacarB',
      'Vencedor'
    ]);
    const histData = histSheet.getDataRange().getValues();
    const todayPrefix = nowStr.slice(0, 10);
    const existingKeys = {};
    for (let i = 1; i < histData.length; i++) {
      const rDate = String(histData[i][0] || '').split(',')[0].trim();
      if (String(histData[i][1]).trim() === session && rDate === todayPrefix) {
        const key = [histData[i][2], histData[i][4], histData[i][5], histData[i][6], histData[i][7]].join('|');
        existingKeys[key] = true;
      }
    }
    const modeName = (state.tournament && state.tournament.mode) || (state.settings && state.settings.gameMode) || '';
    matches.forEach(function (m) {
      const key = [m.matchNumber, m.teamAName || '', m.scoreA, m.teamBName || '', m.scoreB].join('|');
      if (!existingKeys[key]) {
        histSheet.appendRow([
          nowStr,
          session,
          m.matchNumber !== undefined && m.matchNumber !== null ? m.matchNumber : '',
          modeName,
          m.teamAName || '',
          m.scoreA !== undefined && m.scoreA !== null ? m.scoreA : '',
          m.teamBName || '',
          m.scoreB !== undefined && m.scoreB !== null ? m.scoreB : '',
          m.winnerName || ''
        ]);
        existingKeys[key] = true;
      }
    });
  }
}

function doGet(e) {
  try {
    const params = (e && e.parameter) || {};
    const action = params.action || 'ping';
    const session = (params.session || 'quadra1').trim();

    if (action === 'ping') {
      return jsonResponse({ ok: true, version: 2, message: 'Planilha conectada com sucesso (v2)!' });
    }

    if (action === 'load') {
      const ss = SpreadsheetApp.getActiveSpreadsheet();
      const sheet = ss.getSheetByName(SHEET_STATE);
      if (!sheet) {
        return jsonResponse({ ok: true, found: false, session: session });
      }

      const data = sheet.getDataRange().getValues();
      for (let i = 1; i < data.length; i++) {
        if (String(data[i][0]).trim() === session) {
          let jsonStr = '';
          for (let c = 5; c < data[i].length; c++) {
            if (data[i][c]) jsonStr += String(data[i][c]);
          }
          if (!jsonStr) {
            return jsonResponse({ ok: true, found: false, session: session });
          }
          const parsed = JSON.parse(jsonStr);
          return jsonResponse({
            ok: true,
            found: true,
            session: session,
            updatedAt: parsed.updatedAt || 0,
            state: parsed
          });
        }
      }

      return jsonResponse({ ok: true, found: false, session: session });
    }

    return jsonResponse({ ok: false, error: 'Ação GET desconhecida.' });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err) });
  }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);

  try {
    const raw = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    const body = JSON.parse(raw);
    const action = body.action || 'saveState';
    const session = String(body.session || 'quadra1').trim() || 'quadra1';
    const ss = SpreadsheetApp.getActiveSpreadsheet();

    if (action === 'saveState' && body.state) {
      const sheet = getOrCreateSheet(ss, SHEET_STATE, [
        'Sessao',
        'AtualizadoEm',
        'DiaAtivo',
        'PartidaAtual',
        'TotalPartidas',
        'EstadoJSON'
      ]);

      const state = body.state;
      const jsonStr = JSON.stringify(state);
      const chunks = splitChunks(jsonStr, CHUNK_SIZE);

      const matchLabel = state.currentMatch
        ? '#' + state.currentMatch.matchNumber + ' (' + state.currentMatch.scoreA + 'x' + state.currentMatch.scoreB + ')'
        : 'Nenhuma';
      const totalMatches = (state.tournament && Array.isArray(state.tournament.matches))
        ? state.tournament.matches.length
        : 0;

      const nowStr = new Date().toLocaleString('pt-BR');
      const rowValues = [
        session,
        nowStr,
        state.dayActive ? 'SIM' : 'NAO',
        matchLabel,
        totalMatches,
        ...chunks
      ];

      const data = sheet.getDataRange().getValues();
      let rowIndex = -1;
      for (let i = 1; i < data.length; i++) {
        if (String(data[i][0]).trim() === session) {
          rowIndex = i + 1;
          break;
        }
      }

      const maxCols = Math.max(sheet.getLastColumn(), rowValues.length);
      while (rowValues.length < maxCols) {
        rowValues.push('');
      }

      if (rowIndex > 0) {
        sheet.getRange(rowIndex, 1, 1, rowValues.length).setValues([rowValues]);
      } else {
        sheet.appendRow(rowValues);
      }

      syncRankingSheets(ss, session, state, nowStr);
    }

    if (body.matchSummary) {
      const m = body.matchSummary;
      const histSheet = getOrCreateSheet(ss, SHEET_HISTORY, [
        'DataHora',
        'Sessao',
        'Partida',
        'Modo',
        'EquipeA',
        'PlacarA',
        'EquipeB',
        'PlacarB',
        'Vencedor'
      ]);
      const nowMatchStr = new Date().toLocaleString('pt-BR');
      const todayPrefix = nowMatchStr.slice(0, 10);
      const histData = histSheet.getDataRange().getValues();
      const targetKey = [
        m.matchNumber !== undefined && m.matchNumber !== null ? m.matchNumber : '',
        m.teamAName || '',
        m.scoreA !== undefined && m.scoreA !== null ? m.scoreA : '',
        m.teamBName || '',
        m.scoreB !== undefined && m.scoreB !== null ? m.scoreB : ''
      ].join('|');
      let alreadyExists = false;
      for (let i = 1; i < histData.length; i++) {
        const rDate = String(histData[i][0] || '').split(',')[0].trim();
        if (String(histData[i][1]).trim() === session && rDate === todayPrefix) {
          const rowKey = [histData[i][2], histData[i][4], histData[i][5], histData[i][6], histData[i][7]].join('|');
          if (rowKey === targetKey) {
            alreadyExists = true;
            break;
          }
        }
      }
      if (!alreadyExists) {
        histSheet.appendRow([
          nowMatchStr,
          session,
          m.matchNumber !== undefined && m.matchNumber !== null ? m.matchNumber : '',
          m.mode || '',
          m.teamAName || '',
          m.scoreA !== undefined && m.scoreA !== null ? m.scoreA : '',
          m.teamBName || '',
          m.scoreB !== undefined && m.scoreB !== null ? m.scoreB : '',
          m.winnerName || ''
        ]);
      }
    }

    return jsonResponse({ ok: true, version: 2, session: session, savedAt: Date.now() });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}
