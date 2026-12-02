/*
 * Vollbild-Effekte der Anzeigen (/livescore, /lounge).
 *
 *   DartsEffects.show180('Anna')   // 3 s pulsierendes 180-Overlay über allem
 *   DartsEffects.showResults(true) // Endergebnis (/results) als Vollbild über der Seite
 *
 * Das Overlay wird beim ersten Aufruf erzeugt. Eine weitere 180 während des
 * Effekts startet ihn mit dem neuen Namen von vorn. Die Dauer (3 × 1 s Puls)
 * ist in styles.css (.max180) und hier (DURATION_MS) identisch.
 *
 * Klassisches ES2015-Skript (kein Modul) für ältere TV-Browser.
 */
(function (global) {
  'use strict';

  var DURATION_MS = 3000;
  var overlay = null;
  var timer = null;

  function ensureOverlay() {
    if (overlay) return overlay;
    overlay = document.createElement('div');
    overlay.className = 'max180';
    overlay.hidden = true;
    overlay.setAttribute('aria-live', 'assertive');

    var num = document.createElement('div');
    num.className = 'num';
    num.textContent = '180';
    var who = document.createElement('div');
    who.className = 'who';

    overlay.appendChild(num);
    overlay.appendChild(who);
    document.body.appendChild(overlay);
    return overlay;
  }

  function show180(name) {
    var el = ensureOverlay();
    el.querySelector('.who').textContent = name || '';
    clearTimeout(timer);
    el.classList.remove('on');
    el.hidden = false;
    void el.offsetWidth; // Reflow erzwingen, damit die Animation neu startet
    el.classList.add('on');
    timer = setTimeout(function () {
      el.classList.remove('on');
      el.hidden = true;
    }, DURATION_MS);
  }

  /**
   * Endergebnis über die ganze Seite legen, solange phase === 'finished': /results als
   * Vollbild-iframe — Markup und Rendering gibt es so nur einmal, und die Seite darunter
   * (samt Kamera-Streams) bleibt geladen. /results rendert mit eigener Verbindung aus
   * dem STATE. Öffnet UNDO die letzte Partie wieder, verschwindet das Overlay.
   */
  var resultsFrame = null;

  function showResults(visible) {
    if (visible && !resultsFrame) {
      resultsFrame = document.createElement('iframe');
      resultsFrame.className = 'results-frame';
      resultsFrame.setAttribute('title', 'Endergebnis');
      resultsFrame.src = '/results/';
      document.body.appendChild(resultsFrame);
    } else if (!visible && resultsFrame) {
      resultsFrame.parentNode.removeChild(resultsFrame);
      resultsFrame = null;
    }
  }

  global.DartsEffects = { show180: show180, showResults: showResults, DURATION_MS: DURATION_MS };
})(window);
