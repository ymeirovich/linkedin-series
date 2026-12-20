/* Closing card for every series video: the author's name and the Substack address, nothing else (no call to action).
 * The address comes from window.SERIES (shared/series.js), which tools/cards.mjs writes from config/series.json.
 * A composition holds a copy of this file; never edit the copy — change this file and re-run tools/cards.mjs.
 *
 * Wiring, in a composition's index.html, after the scenes and captions are on the master timeline:
 *   <script src="shared/series.js"></script>
 *   <script src="shared/series-cards.js"></script>
 *   const end = SeriesCards.closing(document.getElementById('stage'), master, B.meta.total);
 *   master.set({}, {}, end); window.__dur = end;   // and clamp __seek to `end`
 *
 * Rules it keeps: --yz tokens only; no text under 26px; content inside y 90-900; nothing in the caption band.
 */
(function (global) {
  // The card's length lives in config/series.json (closingCard), carried here by window.SERIES; 0.5 / 3.0 only if it is absent.
  var cc = (global.SERIES && global.SERIES.closingCard) || {};
  var FADE = typeof cc.fadeSec === 'number' ? cc.fadeSec : 0.5;  // seconds to fade in
  var HOLD = typeof cc.holdSec === 'number' ? cc.holdSec : 3.0;  // seconds fully visible

  function el(tag, css, parent, text) {
    var e = global.document.createElement(tag);
    e.style.cssText = css;
    if (text) e.textContent = text;
    parent.appendChild(e);
    return e;
  }

  /**
   * Adds the closing card to the timeline at t0 and returns the time the video should end.
   * @param {HTMLElement} stage the 1920x1080 stage element
   * @param {object} tl the GSAP master timeline
   * @param {number} t0 when the card starts (normally the end of the last scene)
   */
  function closing(stage, tl, t0) {
    var s = global.SERIES;
    if (!s || !s.host) throw new Error('SeriesCards: window.SERIES is missing; load shared/series.js first');
    var card = el('div', 'position:absolute;left:0;top:0;width:1920px;height:1080px;background:var(--yz-ink);opacity:0', stage);
    card.setAttribute('data-series-card', 'closing');
    var box = el('div', 'position:absolute;left:0;top:90px;width:1920px;height:810px;display:flex;flex-direction:column;' +
      'align-items:center;justify-content:center', card);
    el('div', 'font-family:var(--yz-font-display);font-size:64px;font-weight:var(--yz-w-med);color:var(--yz-fg)', box, s.author || '');
    el('div', 'width:120px;height:3px;background:var(--yz-signal);margin:36px 0', box);
    el('div', 'font-family:var(--yz-font-mono);font-size:44px;letter-spacing:.04em;color:var(--yz-signal)', box, s.host);
    tl.to(card, { opacity: 1, duration: FADE }, t0);
    return t0 + FADE + HOLD;
  }

  global.SeriesCards = { closing: closing, FADE: FADE, HOLD: HOLD };
})(typeof window !== 'undefined' ? window : globalThis);
