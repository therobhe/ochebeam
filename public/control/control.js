/*
 * /control — einzige Schreib-Oberfläche (Spec 9.1).
 * Rendert den STATE wie die Anzeigen und sendet Commands (Spec 8). Der eigene
 * UI-Zustand beschränkt sich auf Eingabefelder; alles andere kommt aus dem STATE.
 */
(function () {
  'use strict';
  var R = window.DartsRender;
  var $ = function (id) { return document.getElementById(id); };

  var state = null;
  var editingId = null;      // Spieler, der gerade umbenannt wird
  var awaiting = null;       // 'visit' | 'add' — Eingabe leeren, sobald der STATE kommt
  var toastTimer = null;

  // Mit 3 Darts (inkl. Fehlwürfen) erreichbare Summen — nur für die optionale Warnung (Spec 6.2)
  var POSSIBLE_SUMS = (function () {
    var values = [0, 25, 50];
    for (var n = 1; n <= 20; n++) values.push(n, 2 * n, 3 * n);
    var sums = {};
    values.forEach(function (a) {
      values.forEach(function (b) {
        values.forEach(function (c) { sums[a + b + c] = true; });
      });
    });
    return sums;
  })();

  var client = window.DartsWS.connect({
    role: 'control',
    onState: onState,
    onError: onError,
    onStatus: function (status) {
      var conn = $('conn');
      conn.className = 'conn ' + (status === 'open' ? 'ok' : 'bad');
      conn.textContent = status === 'open' ? '● verbunden' : '● getrennt — verbinde neu …';
    },
  });

  function send(type, payload) {
    if (!client.send(type, payload)) {
      awaiting = null;
      toast('Keine Verbindung zum Server.');
      return false;
    }
    return true;
  }

  function toast(message, kind) {
    var el = $('toast');
    el.textContent = message;
    el.className = 'toast' + (kind === 'warn' ? ' warn' : '');
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, kind === 'warn' ? 6000 : 5000);
  }

  function onState(next) {
    state = next;
    if (awaiting === 'visit') $('sumInput').value = '';
    if (awaiting === 'add') {
      $('newName').value = '';
      $('newName').focus();
    }
    awaiting = null;
    render();
  }

  function onError(message) {
    awaiting = null; // Eingabe stehen lassen, damit sie korrigiert werden kann
    if (state && state.phase === 'running' && !$('entryBox').hidden) {
      $('entryError').textContent = message;
      if (!$('sumInput').disabled) $('sumInput').select();
    } else {
      toast(message);
    }
  }

  function render() {
    var running = state.phase === 'running';
    $('setupView').hidden = running;
    $('runningView').hidden = !running;
    if (running) renderRunning();
    else renderSetup();
  }

  // ===================================================================== SETUP

  function renderSetup() {
    var config = state.config;
    R.setText($('phaseInfo'), 'Setup');

    var buttons = $('scoreButtons').querySelectorAll('button');
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].classList.toggle('on', Number(buttons[i].getAttribute('data-score')) === config.startScore);
    }
    if (document.activeElement !== $('legsInput')) $('legsInput').value = config.legsPerMatch;

    renderPlayerList();

    var n = state.players.length;
    R.setText($('playerCount'), 'Spieler (' + n + ')');
    $('noPlayers').hidden = n > 0;
    $('startTournament').disabled = n < 2;
    R.setText(
      $('startHint'),
      n < 2 ? 'Mindestens 2 Spieler.' : (n * (n - 1)) / 2 + ' Partien, jeder gegen jeden.',
    );
  }

  function renderPlayerList() {
    var list = $('playerList');
    // Getippten Entwurf über ein Re-Render hinweg behalten — nur für denselben Spieler
    var draft = $('editName');
    var draftValue =
      draft && draft.closest('li').getAttribute('data-id') === editingId ? draft.value : null;
    list.textContent = '';

    state.players.forEach(function (player) {
      var li = document.createElement('li');
      li.setAttribute('data-id', player.id);

      if (player.id === editingId) {
        var input = document.createElement('input');
        input.className = 'text';
        input.id = 'editName';
        input.maxLength = 30;
        input.value = draftValue !== null ? draftValue : player.name;
        li.appendChild(input);
        li.appendChild(button('Speichern', 'btn ok small', 'save'));
        li.appendChild(button('Abbrechen', 'btn undo small', 'cancel'));
      } else {
        var name = document.createElement('span');
        name.className = 'pn';
        name.textContent = player.name;
        li.appendChild(name);

        var label = document.createElement('label');
        label.className = 'check';
        var box = document.createElement('input');
        box.type = 'checkbox';
        box.checked = player.doubleOut;
        box.setAttribute('data-act', 'doubleOut');
        label.appendChild(box);
        label.appendChild(document.createTextNode(' Double-Out'));
        li.appendChild(label);

        li.appendChild(button('Bearb.', 'btn undo small', 'edit'));
        var remove = button('✕', 'btn undo small', 'remove');
        remove.setAttribute('aria-label', player.name + ' entfernen');
        li.appendChild(remove);
      }
      list.appendChild(li);
    });

    var edit = $('editName');
    if (edit && document.activeElement !== edit) edit.focus();
  }

  function button(text, className, action) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = className;
    b.textContent = text;
    b.setAttribute('data-act', action);
    return b;
  }

  $('scoreButtons').addEventListener('click', function (event) {
    var score = event.target.getAttribute('data-score');
    if (score) send('SETUP_TOURNAMENT', { startScore: Number(score) });
  });

  $('legsInput').addEventListener('change', function () {
    var legs = Number(this.value);
    if (!Number.isInteger(legs) || legs < 1) {
      toast('Legs pro Match muss eine ganze Zahl größer 0 sein.');
      this.value = state.config.legsPerMatch;
      return;
    }
    send('SETUP_TOURNAMENT', { legsPerMatch: legs });
  });

  $('addForm').addEventListener('submit', function (event) {
    event.preventDefault();
    var name = $('newName').value.trim();
    if (!name) {
      toast('Bitte einen Namen eingeben.');
      return;
    }
    if (send('ADD_PLAYER', { name: name, doubleOut: $('newDoubleOut').checked })) awaiting = 'add';
  });

  function saveEdit(playerId) {
    var name = $('editName').value.trim();
    editingId = null;
    send('EDIT_PLAYER', { playerId: playerId, name: name });
    renderSetup();
  }

  $('playerList').addEventListener('click', function (event) {
    var action = event.target.getAttribute('data-act');
    var li = event.target.closest('li');
    if (!action || !li) return;
    var playerId = li.getAttribute('data-id');

    if (action === 'edit') {
      editingId = playerId;
      renderSetup();
    } else if (action === 'cancel') {
      editingId = null;
      renderSetup();
    } else if (action === 'save') {
      saveEdit(playerId);
    } else if (action === 'remove') {
      send('REMOVE_PLAYER', { playerId: playerId });
    }
  });

  $('playerList').addEventListener('change', function (event) {
    if (event.target.getAttribute('data-act') !== 'doubleOut') return;
    var playerId = event.target.closest('li').getAttribute('data-id');
    send('EDIT_PLAYER', { playerId: playerId, doubleOut: event.target.checked });
  });

  $('playerList').addEventListener('keydown', function (event) {
    if (event.target.id !== 'editName') return;
    if (event.key === 'Enter') saveEdit(event.target.closest('li').getAttribute('data-id'));
    if (event.key === 'Escape') {
      editingId = null;
      renderSetup();
    }
  });

  $('startTournament').addEventListener('click', function () {
    var n = state.players.length;
    var ok = window.confirm(
      'Turnier starten?\n\n' + n + ' Spieler, ' + (n * (n - 1)) / 2 + ' Partien, ' +
        state.config.startScore + ', ' + state.config.legsPerMatch + ' Legs pro Partie.\n' +
        'Spieler und Einstellungen sind danach nicht mehr änderbar.',
    );
    if (ok) send('START_TOURNAMENT', {});
  });

  // =================================================================== RUNNING

  var STATUS_LABEL = { pending: 'offen', live: 'live', finished: 'fertig' };

  function renderRunning() {
    var config = state.config;
    R.setText($('phaseInfo'), 'Gruppenphase, ' + config.startScore + ', ' + config.legsPerMatch + ' Legs');
    renderMatchList();
    renderMatch();
    renderStandings();
  }

  /** Tabelle: Platz (geteilt bei Gleichstand), Spieler, Leg-Differenz, Punkte. */
  function renderStandings() {
    var body = $('standingsBody');
    body.textContent = '';
    R.places(state.standings).forEach(function (entry) {
      var tr = document.createElement('tr');
      [
        ['pos', entry.place],
        ['player', entry.name],
        ['num legs', R.formatLegDiff(entry.legDiff)],
        ['num pts', entry.points],
      ].forEach(function (cell) {
        var td = document.createElement('td');
        td.className = cell[0];
        td.textContent = cell[1];
        tr.appendChild(td);
      });
      body.appendChild(tr);
    });
  }

  function renderMatchList() {
    var list = $('matchList');
    list.textContent = '';
    state.matches.forEach(function (match) {
      var li = document.createElement('li');
      li.setAttribute('data-id', match.id);
      li.tabIndex = 0;
      if (match.status === 'live') li.classList.add('live');
      if (match.id === state.activeMatchId) li.classList.add('sel');

      var names = document.createElement('span');
      names.textContent = R.playerName(state, match.playerAId) + ' – ' + R.playerName(state, match.playerBId);
      var status = document.createElement('span');
      status.className = 'st';
      status.textContent =
        STATUS_LABEL[match.status] + (match.status === 'pending' ? '' : ' ' + match.legsWonA + ':' + match.legsWonB);
      li.appendChild(names);
      li.appendChild(status);
      list.appendChild(li);
    });

    var finished = state.matches.filter(function (m) { return m.status === 'finished'; }).length;
    var doubleOut = state.players.filter(function (p) { return p.doubleOut; }).map(function (p) { return p.name; });
    R.setText(
      $('setupInfo'),
      state.players.length + ' Spieler, Double-Out: ' + (doubleOut.join(', ') || '—') +
        ' · ' + finished + '/' + state.matches.length + ' Partien fertig',
    );
  }

  function selectMatch(li) {
    var matchId = li && li.getAttribute('data-id');
    if (matchId && matchId !== state.activeMatchId) send('SET_ACTIVE_MATCH', { matchId: matchId });
  }

  $('matchList').addEventListener('click', function (event) {
    selectMatch(event.target.closest('li'));
  });
  $('matchList').addEventListener('keydown', function (event) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      selectMatch(event.target.closest('li'));
    }
  });

  function bindPlayer(id) {
    var root = $(id);
    return {
      root: root,
      turn: root.querySelector('.turn'),
      name: root.querySelector('.name'),
      rest: root.querySelector('.rest'),
      legs: root.querySelector('.legs'),
      avg: root.querySelector('.avg'),
      co: root.querySelector('.co'),
    };
  }
  var playerBoxes = { A: bindPlayer('plA'), B: bindPlayer('plB') };

  function renderMatch() {
    var match = R.activeMatch(state);
    $('noMatch').hidden = !!match;
    $('matchView').hidden = !match;
    if (!match) return;

    var views = {};
    ['A', 'B'].forEach(function (side) {
      var view = (views[side] = R.sideView(state, match, side));
      var box = playerBoxes[side];
      box.root.classList.toggle('active', view.atThrow);
      box.turn.hidden = !view.atThrow;
      R.setText(box.name, view.name + (view.doubleOut ? ' · DO' : ''));
      R.setText(box.rest, view.rest !== null ? view.rest : '–');
      R.setText(box.legs, view.legs);
      R.setText(box.avg, R.formatAverage(view.average));
      R.renderCheckout(box.co, view.checkout, 'span');
    });

    var status = match.status;
    var leg = match.currentLeg;
    var pending = leg ? leg.pendingFinish : null;

    // pending → Anwurf wählen
    $('startBox').hidden = status !== 'pending';
    R.setText($('startA'), views.A.name + ' wirft an');
    R.setText($('startB'), views.B.name + ' wirft an');

    // live → Eingabe + Finish-Dialog
    $('entryBox').hidden = status !== 'live';
    $('finishBox').hidden = !pending;
    $('sumInput').disabled = !!pending;
    $('okBtn').disabled = !!pending;
    if (pending) {
      R.setText($('finishTitle'), 'Finish ' + R.playerName(state, pending.playerId) + ' (' + pending.sum + ')!');
      var dartButtons = $('finishBox').querySelectorAll('button');
      for (var i = 0; i < dartButtons.length; i++) {
        dartButtons[i].disabled = Number(dartButtons[i].getAttribute('data-darts')) < (pending.minDarts || 1);
      }
      $('entryError').textContent = '';
    }

    // finished → Ergebnis
    $('doneBox').hidden = status !== 'finished';
    if (status === 'finished') {
      var a = match.legsWonA;
      var b = match.legsWonB;
      var verdict = a === b ? 'Remis' : 'Sieg ' + (a > b ? views.A.name : views.B.name);
      R.setText($('result'), 'Endstand ' + a + ':' + b + ' — ' + verdict);
    }

    if (status === 'live' && !pending && !isTyping()) $('sumInput').focus();
  }

  function isTyping() {
    var el = document.activeElement;
    return !!el && el !== $('sumInput') && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA');
  }

  function activeMatchId() {
    var match = state && R.activeMatch(state);
    return match ? match.id : null;
  }

  $('startA').addEventListener('click', function () {
    var match = R.activeMatch(state);
    send('START_MATCH', { matchId: match.id, firstLegStarterId: match.playerAId });
  });
  $('startB').addEventListener('click', function () {
    var match = R.activeMatch(state);
    send('START_MATCH', { matchId: match.id, firstLegStarterId: match.playerBId });
  });

  $('entryForm').addEventListener('submit', function (event) {
    event.preventDefault();
    var raw = $('sumInput').value.trim();
    var error = '';
    if (raw === '') error = 'Bitte die 3-Dart-Summe eingeben.';
    else if (!/^\d+$/.test(raw)) error = 'Die Aufnahme muss eine ganze Zahl sein.';
    else if (Number(raw) > 180) error = 'Die Aufnahme muss zwischen 0 und 180 liegen.';
    $('entryError').textContent = error;
    if (error) {
      $('sumInput').select(); // Weitertippen ersetzt die ungültige Eingabe
      return; // ungültig → nicht senden (Spec 9.1)
    }

    var sum = Number(raw);
    if (send('ENTER_VISIT', { matchId: activeMatchId(), sum: sum })) {
      awaiting = 'visit';
      if (!POSSIBLE_SUMS[sum]) {
        toast('Hinweis: ' + sum + ' ist mit 3 Darts nicht möglich — trotzdem eingetragen. Ggf. Undo.', 'warn');
      }
    }
  });

  function undo() {
    var matchId = activeMatchId();
    if (!matchId) return;
    $('entryError').textContent = '';
    send('UNDO', { matchId: matchId });
  }
  $('undoBtn').addEventListener('click', undo);
  $('undoDoneBtn').addEventListener('click', undo);

  function confirmCheckout(darts) {
    send('CONFIRM_CHECKOUT', { matchId: activeMatchId(), dartsUsed: darts });
  }
  $('finishBox').addEventListener('click', function (event) {
    var darts = event.target.getAttribute('data-darts');
    if (darts && !event.target.disabled) confirmCheckout(Number(darts));
  });

  document.addEventListener('keydown', function (event) {
    if (!state || state.phase !== 'running') return;

    // Finish-Dialog: Tasten 1–3
    if (!$('finishBox').hidden && /^[123]$/.test(event.key)) {
      var target = $('finishBox').querySelector('[data-darts="' + event.key + '"]');
      if (target && !target.disabled) {
        event.preventDefault();
        confirmCheckout(Number(event.key));
      }
      return;
    }

    // ⌘Z / Strg+Z = Undo, solange im Eingabefeld nichts steht (sonst normales Text-Undo)
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z' && !event.shiftKey) {
      var el = document.activeElement;
      var typing = el && el.tagName === 'INPUT' && el.value !== '';
      var match = R.activeMatch(state);
      if (!typing && match && match.status !== 'pending') {
        event.preventDefault();
        undo();
      }
    }
  });
})();
