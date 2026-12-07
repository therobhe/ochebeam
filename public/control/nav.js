/*
 * /control navbar: links to the displays. On small screens (CSS breakpoint in
 * control.css) the links collapse into a burger button that opens a full-screen menu.
 * Classic ES2015 script like the other pages.
 */
(function () {
  'use strict';
  var nav = document.querySelector('.viewnav');
  var toggle = document.getElementById('navToggle');
  var closeBtn = document.getElementById('navClose');
  var menu = document.getElementById('navMenu');
  if (!nav || !toggle || !closeBtn || !menu) return;

  function isOpen() {
    return nav.classList.contains('open');
  }

  function setOpen(open, restoreFocus) {
    nav.classList.toggle('open', open);
    document.body.classList.toggle('nav-open', open);
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) {
      closeBtn.focus();
    } else if (restoreFocus) {
      toggle.focus();
    }
  }

  toggle.addEventListener('click', function () { setOpen(true); });
  closeBtn.addEventListener('click', function () { setOpen(false, true); });

  // A link opens its display in a new tab; when you come back, the menu is closed.
  menu.addEventListener('click', function (event) {
    var el = event.target;
    while (el && el !== menu && el.tagName !== 'A') el = el.parentNode;
    if (el && el.tagName === 'A' && isOpen()) setOpen(false);
  });

  // While the menu is open it owns the keyboard: Escape closes it, Tab stays inside, and
  // the control shortcuts (1–3 in the finish prompt, Ctrl+Z = undo) must not fire behind it.
  // Capture phase on window runs before control.js's listener on document.
  window.addEventListener('keydown', function (event) {
    if (!isOpen()) return;
    event.stopPropagation();
    if (event.key === 'Escape' || event.key === 'Esc') {
      event.preventDefault();
      setOpen(false, true);
    } else if (event.key === 'Tab') {
      var focusable = menu.querySelectorAll('button, a[href]');
      var first = focusable[0];
      var last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  }, true);

  // Growing past the breakpoint: the menu is inline again, so drop the open state.
  if (window.matchMedia) {
    var wide = window.matchMedia('(min-width: 761px)');
    var onChange = function () { if (wide.matches && isOpen()) setOpen(false); };
    if (wide.addEventListener) wide.addEventListener('change', onChange);
    else if (wide.addListener) wide.addListener(onChange);
  }
})();
