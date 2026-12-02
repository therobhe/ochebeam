/*
 * Full-screen effects for the displays (/livescore, /lounge).
 *
 *   DartsEffects.show180('Anna')   // 3 s pulsing 180 overlay on top of everything
 *   DartsEffects.showResults(true) // final results (/results) full screen over the page
 *
 * The overlay is created on the first call. Another 180 during the effect
 * restarts it with the new name. The duration (3 × 1 s pulse) is the same in
 * styles.css (.max180) and here (DURATION_MS).
 *
 * Classic ES2015 script (not a module) for older TV browsers.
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
    void el.offsetWidth; // force a reflow so the animation restarts
    el.classList.add('on');
    timer = setTimeout(function () {
      el.classList.remove('on');
      el.hidden = true;
    }, DURATION_MS);
  }

  /**
   * Lay the final results over the whole page while phase === 'finished': /results as a
   * full-screen iframe — so markup and rendering exist only once, and the page below
   * (camera streams included) stays loaded. /results renders from the STATE over its
   * own connection. If UNDO reopens the last match, the overlay disappears.
   */
  var resultsFrame = null;

  function showResults(visible) {
    if (visible && !resultsFrame) {
      resultsFrame = document.createElement('iframe');
      resultsFrame.className = 'results-frame';
      resultsFrame.setAttribute('title', 'Final results');
      resultsFrame.src = '/results/';
      document.body.appendChild(resultsFrame);
    } else if (!visible && resultsFrame) {
      resultsFrame.parentNode.removeChild(resultsFrame);
      resultsFrame = null;
    }
  }

  global.DartsEffects = { show180: show180, showResults: showResults, DURATION_MS: DURATION_MS };
})(window);
