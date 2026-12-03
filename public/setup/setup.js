/*
 * / — setup page: the addresses + QR codes of all screens, and the cameras.
 * Opens automatically in the browser when the server starts. Saving a camera
 * writes config.json (POST /api/config); the server then sends the new URL with the
 * STATE, so /lounge switches over without a reload.
 * Classic ES2015-compatible script like the other pages (no fetch, no modules).
 */
(function () {
  'use strict';

  var CAMERA_PORT = 8080; // default of common IP camera apps (e.g. IP Webcam)
  var CAMERA_PATH = '/video';

  /**
   * What the user typed → stream URL.
   * "192.168.1.23"          → http://192.168.1.23:8080/video  (template)
   * "192.168.1.23:4444"     → http://192.168.1.23:4444/video
   * "192.168.1.23:4444/x"   → http://192.168.1.23:4444/x
   * "http(s)://…"           → unchanged
   */
  function cameraUrlFromInput(input) {
    var s = String(input || '').replace(/^\s+|\s+$/g, '');
    if (!s) return '';
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) return s;
    if (/^[^\/:\s]+$/.test(s)) return 'http://' + s + ':' + CAMERA_PORT + CAMERA_PATH;
    if (/^[^\/\s]+:\d+$/.test(s)) return 'http://' + s + CAMERA_PATH;
    return 'http://' + s;
  }

  /** Saved URL → what the input shows: just the IP if it follows the template. */
  function inputFromCameraUrl(url) {
    var m = /^http:\/\/([^\/:]+):8080\/video$/.exec(url || '');
    return m ? m[1] : url || '';
  }

  window.DartsSetup = { cameraUrlFromInput: cameraUrlFromInput, inputFromCameraUrl: inputFromCameraUrl };
  if (!window.document) return; // loaded in the tests (node:vm) — no page to drive

  var VIEWS = [
    { path: '/control', name: 'Control', tag: 'This computer', desc: 'Enter the scores. The only page that changes anything.', control: true },
    { path: '/livescore', name: 'Livescore', tag: 'TV at the board', desc: 'Big live score of the current match.' },
    { path: '/lounge', name: 'Lounge', tag: 'TV in the lounge', desc: 'Camera picture with the score and the standings.' },
    { path: '/table', name: 'Table', tag: 'Any screen', desc: 'Standings and all matches.' },
    { path: '/results', name: 'Results', tag: 'Any screen', desc: 'Champion and final table after the last match.' },
  ];
  var TEST_TIMEOUT_MS = 10000;
  var POLL_MS = 300;

  var info = null; // GET /api/config

  // ------------------------------------------------------------------ helpers
  function $(id) {
    return document.getElementById(id);
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  /** XMLHttpRequest with JSON; done(errorMessage, data). */
  function request(method, url, body, done) {
    var xhr = new XMLHttpRequest();
    xhr.open(method, url);
    if (body) xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.onload = function () {
      var data = null;
      try {
        data = JSON.parse(xhr.responseText);
      } catch (err) {
        data = null;
      }
      if (xhr.status >= 200 && xhr.status < 300) done(null, data);
      else done((data && data.error) || 'The server answered with error ' + xhr.status + '.', data);
    };
    xhr.onerror = function () {
      done('The ochecast server cannot be reached. Is its window still open?');
    };
    xhr.send(body ? JSON.stringify(body) : null);
  }

  function setMessage(node, kind, text) {
    node.className = 'msg' + (kind ? ' ' + kind : '');
    node.textContent = text || '';
  }

  /** Copy to the clipboard. navigator.clipboard only exists in secure contexts (not via the LAN IP). */
  function copyText(text, done) {
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(function () { done(true); }, function () { done(false); });
      return;
    }
    var area = el('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    document.body.appendChild(area);
    area.select();
    var ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (err) {
      ok = false;
    }
    document.body.removeChild(area);
    done(ok);
  }

  // -------------------------------------------------------------- QR codes
  /** QR code as SVG markup: dark modules on chalk with a 4-module quiet zone (scanners need it). */
  function qrSvg(text) {
    var qr = window.qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    var count = qr.getModuleCount();
    var quiet = 4;
    var size = count + quiet * 2;
    var path = '';
    for (var row = 0; row < count; row++) {
      for (var col = 0; col < count; col++) {
        if (qr.isDark(row, col)) path += 'M' + (col + quiet) + ',' + (row + quiet) + 'h1v1h-1z';
      }
    }
    return (
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + size + ' ' + size + '" shape-rendering="crispEdges">' +
      '<rect width="' + size + '" height="' + size + '" fill="#ECE4D1"/><path d="' + path + '" fill="#141210"/></svg>'
    );
  }

  // ----------------------------------------------------------------- views
  function renderViews() {
    var base = 'http://' + (info.lanAddress || location.hostname) + ':' + info.port;
    var list = $('views');
    list.textContent = '';
    VIEWS.forEach(function (view) {
      var url = base + view.path;
      var card = el('article', 'view' + (view.control ? ' control' : ''));

      var head = el('div', 'v-head');
      head.appendChild(el('span', 'v-name', view.name));
      head.appendChild(el('span', 'v-tag', view.tag));
      card.appendChild(head);

      // /control only accepts input from this computer — a QR code for a phone would
      // lead to a page that cannot enter scores. With allowRemoteControl it can.
      if (view.control && !info.allowRemoteControl) {
        var local = el('div', 'qr qr-local');
        local.appendChild(el('b', '', 'Use it here'));
        local.appendChild(el('span', '', 'Scores can only be entered on this computer.'));
        card.appendChild(local);
      } else {
        var qr = el('div', 'qr');
        qr.innerHTML = qrSvg(url); // markup built from numbers only
        qr.setAttribute('role', 'img');
        qr.setAttribute('aria-label', 'QR code for ' + url);
        card.appendChild(qr);
      }

      card.appendChild(el('p', 'v-desc', view.desc));
      // Line break only before the path, never inside the address.
      var address = el('div', 'url', base);
      address.appendChild(document.createElement('wbr'));
      address.appendChild(document.createTextNode(view.path));
      card.appendChild(address);

      var actions = el('div', 'v-actions');
      var open = el('a', 'btn ' + (view.control ? 'red' : 'ghost'), 'Open');
      open.href = view.path;
      open.target = '_blank';
      open.rel = 'noopener';
      actions.appendChild(open);
      var copy = el('button', 'btn ghost', 'Copy address');
      copy.type = 'button';
      copy.onclick = function () {
        copyText(url, function (ok) {
          copy.textContent = ok ? 'Copied ✓' : 'Copy failed';
          setTimeout(function () { copy.textContent = 'Copy address'; }, 1600);
        });
      };
      actions.appendChild(copy);
      card.appendChild(actions);
      list.appendChild(card);
    });
  }

  // --------------------------------------------------------------- cameras
  /** One camera block: input, address preview, test with live picture, save. */
  function setupCamera(root, field) {
    var input = root.querySelector('.cam-input');
    var streamUrl = root.querySelector('.stream-url');
    var saved = root.querySelector('.saved');
    var msg = root.querySelector('.msg');
    var preview = root.querySelector('.preview');
    var testBtn = root.querySelector('.test');
    var saveBtn = root.querySelector('.save');
    var closeBtn = root.querySelector('.close-preview');
    var timers = { poll: null, timeout: null };

    function currentUrl() {
      return cameraUrlFromInput(input.value);
    }

    function showStreamUrl() {
      var url = currentUrl();
      streamUrl.textContent = url || 'http://<IP>:' + CAMERA_PORT + CAMERA_PATH;
      streamUrl.classList.toggle('empty', !url);
    }

    function showSaved() {
      var url = info[field];
      saved.textContent = url ? 'Saved: ' + url : 'No camera saved yet.';
      saved.classList.toggle('on', !!url);
    }

    function stopTest() {
      clearInterval(timers.poll);
      clearTimeout(timers.timeout);
      // A fresh <img> without src closes the MJPEG connection (camera apps allow few viewers).
      var img = preview.querySelector('img');
      var fresh = img.cloneNode(false);
      fresh.removeAttribute('src');
      img.onload = img.onerror = null;
      img.parentNode.replaceChild(fresh, img);
    }

    function test() {
      var url = currentUrl();
      if (!url) {
        setMessage(msg, 'bad', 'Enter the IP address shown in the camera app first.');
        input.focus();
        return;
      }
      stopTest();
      preview.hidden = false;
      var img = preview.querySelector('img');
      setMessage(msg, '', 'Connecting to ' + url + ' …');

      function ok() {
        clearInterval(timers.poll);
        clearTimeout(timers.timeout);
        setMessage(msg, 'good', 'Picture received. Click "Save" so the lounge TV uses this camera.');
      }
      function fail() {
        stopTest();
        preview.hidden = true;
        setMessage(
          msg,
          'bad',
          'No picture from ' + url + '. Check: is the camera app running and streaming? ' +
            'Are the phone and this computer on the same Wi-Fi? Is the IP exactly as shown in the app?'
        );
      }
      img.onload = ok;
      img.onerror = fail;
      img.src = url;
      // MJPEG streams don't fire `load` reliably in every browser — check for a first frame.
      timers.poll = setInterval(function () {
        if (img.naturalWidth > 0) ok();
      }, POLL_MS);
      timers.timeout = setTimeout(function () {
        if (!(img.naturalWidth > 0)) fail();
      }, TEST_TIMEOUT_MS);
    }

    function save() {
      var url = currentUrl();
      var body = {};
      body[field] = url;
      saveBtn.disabled = true;
      setMessage(msg, '', 'Saving …');
      request('POST', '/api/config', body, function (error, data) {
        saveBtn.disabled = false;
        if (error) {
          setMessage(msg, 'bad', error);
          return;
        }
        info = data;
        showSaved();
        setMessage(
          msg,
          'good',
          url ? 'Saved. The lounge TV switches to this camera by itself.' : 'Camera removed.'
        );
      });
    }

    input.value = inputFromCameraUrl(info[field]);
    showStreamUrl();
    showSaved();
    input.oninput = function () {
      showStreamUrl();
      setMessage(msg, '', '');
    };
    input.onkeydown = function (event) {
      if (event.key === 'Enter') test();
    };
    testBtn.onclick = test;
    saveBtn.onclick = save;
    closeBtn.onclick = function () {
      stopTest();
      preview.hidden = true;
      setMessage(msg, '', '');
    };
  }

  // ------------------------------------------------------------------ start
  request('GET', '/api/config', null, function (error, data) {
    if (error) {
      $('loadError').hidden = false;
      $('loadError').textContent = error;
      return;
    }
    info = data;
    $('serverAddress').textContent = (info.lanAddress || location.hostname) + ':' + info.port;
    $('noNetwork').hidden = !!info.lanAddress;
    renderViews();
    setupCamera($('camBoard'), 'cameraStreamUrl');
    setupCamera($('camPlayer'), 'playerCameraStreamUrl');

    // The second camera is optional: folded away until it is wanted (or already saved).
    var player = $('camPlayer');
    var add = $('addPlayerCam');
    player.hidden = !info.playerCameraStreamUrl;
    add.hidden = !player.hidden;
    add.onclick = function () {
      player.hidden = false;
      add.hidden = true;
      player.querySelector('.cam-input').focus();
    };
    $('content').hidden = false;
  });
})();
