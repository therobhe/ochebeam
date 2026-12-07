/*
 * /control — the only page that can write (spec 9.1).
 * Renders the STATE like the displays and sends commands (spec 8). Its own UI state
 * is limited to input fields; everything else comes from the STATE.
 */
(function () {
  'use strict';
  var R = window.DartsRender;
  var K = window.DartsKeypad;
  var $ = function (id) { return document.getElementById(id); };

  var state = null;
  var editingId = null;      // player currently being renamed
  var awaiting = null;       // 'visit' | 'add' | 'name' — clear the input once the STATE arrives
  var toastTimer = null;

  // Totals reachable with 3 darts (misses included) — only for the optional warning (spec 6.2)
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
      conn.textContent = status === 'open' ? '● connected' : '● disconnected — reconnecting …';
    },
  });

  function send(type, payload) {
    if (!client.send(type, payload)) {
      awaiting = null;
      toast('No connection to the server.');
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
    if (awaiting === 'name') $('nameInput').value = next.config.name;
    if (awaiting === 'add') {
      $('newName').value = '';
      $('newName').focus();
    }
    awaiting = null;
    render();
  }

  function onError(message) {
    awaiting = null; // keep the input so it can be corrected
    if (state && state.phase !== 'setup' && !$('entryBox').hidden) {
      $('entryError').textContent = message;
      if (!$('sumInput').disabled) $('sumInput').select();
    } else {
      toast(message);
    }
  }

  function render() {
    var running = state.phase !== 'setup'; // 'finished' too: UNDO must stay possible
    R.setText($('tournamentName'), R.tournamentName(state));
    R.setTitle(state, 'Control');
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
    if (document.activeElement !== $('nameInput')) $('nameInput').value = config.name;

    renderPlayerList();

    var n = state.players.length;
    R.setText($('playerCount'), 'Players (' + n + ')');
    $('noPlayers').hidden = n > 0;
    $('startTournament').disabled = n < 2;
    R.setText(
      $('startHint'),
      n < 2 ? 'At least 2 players.' : (n * (n - 1)) / 2 + ' matches, round robin.',
    );
  }

  function renderPlayerList() {
    var list = $('playerList');
    // Keep a typed draft across a re-render — only for the same player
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
        li.appendChild(button('Save', 'btn ok small', 'save'));
        li.appendChild(button('Cancel', 'btn undo small', 'cancel'));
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

        li.appendChild(button('Edit', 'btn undo small', 'edit'));
        var remove = button('✕', 'btn undo small', 'remove');
        remove.setAttribute('aria-label', 'Remove ' + player.name);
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

  // Tournament name: save when leaving the field or on Enter
  $('nameInput').addEventListener('change', function () {
    if (send('SETUP_TOURNAMENT', { name: this.value })) awaiting = 'name';
  });
  $('nameInput').addEventListener('keydown', function (event) {
    if (event.key === 'Enter') this.blur();
  });

  $('legsInput').addEventListener('change', function () {
    var legs = Number(this.value);
    if (!Number.isInteger(legs) || legs < 1) {
      toast('Legs per match must be a whole number greater than 0.');
      this.value = state.config.legsPerMatch;
      return;
    }
    send('SETUP_TOURNAMENT', { legsPerMatch: legs });
  });

  $('addForm').addEventListener('submit', function (event) {
    event.preventDefault();
    var name = $('newName').value.trim();
    if (!name) {
      toast('Please enter a name.');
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
      'Start the tournament?\n\n' + n + ' players, ' + (n * (n - 1)) / 2 + ' matches, ' +
        state.config.startScore + ', ' + state.config.legsPerMatch + ' legs per match.\n' +
        'Players and settings cannot be changed afterwards.',
    );
    if (ok) send('START_TOURNAMENT', {});
  });

  // =================================================================== RUNNING

  function renderRunning() {
    var config = state.config;
    R.setText(
      $('phaseInfo'),
      config.startScore + ', ' + config.legsPerMatch + (config.legsPerMatch === 1 ? ' leg' : ' legs') +
        (state.phase === 'finished' ? ' · Tournament finished' : ''),
    );
    renderMatchList();
    renderMatch();
    renderStandings();
  }

  /** Standings: place (shared on a tie), player, leg difference, points. */
  function renderStandings() {
    R.renderStandingsRows($('standingsBody'), state.standings);
  }

  function renderMatchList() {
    R.renderMatchList($('matchList'), state, { focusable: true }); // clickable → SET_ACTIVE_MATCH

    var finished = state.matches.filter(function (m) { return m.status === 'finished'; }).length;
    var doubleOut = state.players.filter(function (p) { return p.doubleOut; }).map(function (p) { return p.name; });
    R.setText(
      $('setupInfo'),
      state.players.length + ' players, double-out: ' + (doubleOut.join(', ') || '—') +
        ' · ' + finished + '/' + state.matches.length + ' matches done',
    );
  }

  function selectMatch(li) {
    var matchId = li && li.getAttribute('data-id');
    if (matchId && matchId !== state.activeMatchId) send('SET_ACTIVE_MATCH', { matchId: matchId });
  }

  $('matchList').addEventListener('click', function (event) {
    selectMatch(event.target.closest('li[data-id]')); // the match, not the round box
  });
  $('matchList').addEventListener('keydown', function (event) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      selectMatch(event.target.closest('li[data-id]'));
    }
  });

  function bindPlayer(id) {
    var root = $(id);
    return {
      root: root,
      starter: root.querySelector('.starter'),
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
      box.starter.hidden = !view.startedLeg; // dot = threw first in this leg; green strip = at the throw
      R.setText(box.name, view.name + (view.doubleOut ? ' · DO' : ''));
      R.setText(box.rest, view.rest !== null ? view.rest : '–');
      R.setText(box.legs, view.legs);
      R.setText(box.avg, R.formatAverage(view.average));
      R.renderCheckout(box.co, view.checkout, 'span');
    });

    var status = match.status;
    var leg = match.currentLeg;
    var pending = leg ? leg.pendingFinish : null;

    // pending → choose who throws first
    $('startBox').hidden = status !== 'pending';
    R.setText($('startA'), views.A.name + ' throws first');
    R.setText($('startB'), views.B.name + ' throws first');

    // live → input + finish prompt
    $('entryBox').hidden = status !== 'live';
    $('finishBox').hidden = !pending;
    $('sumInput').disabled = !!pending;
    var padKeys = $('keypad').querySelectorAll('button');
    for (var k = 0; k < padKeys.length; k++) padKeys[k].disabled = !!pending;
    if (pending) {
      R.setText($('finishTitle'), 'Finish ' + R.playerName(state, pending.playerId) + ' (' + pending.sum + ')!');
      var dartButtons = $('finishBox').querySelectorAll('button');
      for (var i = 0; i < dartButtons.length; i++) {
        dartButtons[i].disabled = Number(dartButtons[i].getAttribute('data-darts')) < (pending.minDarts || 1);
      }
      $('entryError').textContent = '';
    }

    // finished → result
    $('doneBox').hidden = status !== 'finished';
    if (status === 'finished') {
      var a = match.legsWonA;
      var b = match.legsWonB;
      var verdict = a === b ? 'Draw' : (a > b ? views.A.name : views.B.name) + ' wins';
      R.setText($('result'), 'Final score ' + a + ':' + b + ' — ' + verdict);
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

  // Keyboard Enter (form submit) and the number pad's Enter / shortcut keys all end up here.
  function submitVisit() {
    if ($('sumInput').disabled) return;
    var check = K.validateVisit($('sumInput').value);
    $('entryError').textContent = check.error;
    if (check.error) {
      $('sumInput').select(); // typing on (or a pad digit) replaces the invalid input
      return; // invalid → don't send (spec 9.1)
    }

    var sum = check.sum;
    if (send('ENTER_VISIT', { matchId: activeMatchId(), sum: sum })) {
      awaiting = 'visit';
      if (!POSSIBLE_SUMS[sum]) {
        toast('Note: ' + sum + ' is not possible with 3 darts — entered anyway. Undo if needed.', 'warn');
      }
    }
  }
  $('entryForm').addEventListener('submit', function (event) {
    event.preventDefault();
    submitVisit();
  });

  // Number pad (phones/tablets): edits the same input field as the keyboard.
  // On desktops a mousedown would move the focus to the pad button — keep it in the field.
  $('keypad').addEventListener('mousedown', function (event) {
    if (event.target.closest('button')) event.preventDefault();
  });
  $('keypad').addEventListener('click', function (event) {
    var button = event.target.closest('button');
    if (!button || button.disabled) return;
    var input = $('sumInput');
    var allSelected = input.value !== '' &&
      input.selectionStart === 0 && input.selectionEnd === input.value.length;
    var result = K.press(input.value, button.getAttribute('data-key'), allSelected);
    input.value = result.value;
    if (result.submit) submitVisit();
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
    if (!state || state.phase === 'setup') return;

    // Finish prompt: keys 1–3
    if (!$('finishBox').hidden && /^[123]$/.test(event.key)) {
      var target = $('finishBox').querySelector('[data-darts="' + event.key + '"]');
      if (target && !target.disabled) {
        event.preventDefault();
        confirmCheckout(Number(event.key));
      }
      return;
    }

    // ⌘Z / Ctrl+Z = undo while the input field is empty (otherwise normal text undo)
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
