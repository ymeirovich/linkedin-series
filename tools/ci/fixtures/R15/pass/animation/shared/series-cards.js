/* Shared cards for every series video. closing(): the author's name and the Substack address, nothing else (no call to action).
 * The address comes from window.SERIES (shared/series.js), which tools/cards.mjs writes from config/series.json.
 * opening(): the title and the one-line value proposition (the promise), on screen from t0 and spoken as the narration's
 * first sentence. Both come from window.POST (shared/post.js), which tools/cards.mjs writes from the post's `opening` entry.
 * A composition holds a copy of this file; never edit the copy — change this file and re-run tools/cards.mjs.
 *
 * Wiring, in a composition's index.html, after the scenes and captions are on the master timeline:
 *   <script src="shared/series.js"></script>
 *   <script src="shared/series-cards.js"></script>
 *   const end = SeriesCards.closing(document.getElementById('stage'), master, B.meta.total);
 * and, for the opening (also load shared/post.js), before the first scene:
 *   const open = SeriesCards.opening(stage, master, 0, T.beats.s02);   // until = end of the spoken promise
 *   // the first scene starts at `open`
 *   master.set({}, {}, end); window.__dur = end;   // and clamp __seek to `end`
 *
 * Rules it keeps: --yz tokens only; no text under 26px; content inside y 90-900; nothing in the caption band.
 */
(function (global) {
  // The card's length lives in config/series.json (closingCard), carried here by window.SERIES; 0.5 / 3.0 only if it is absent.
  var cc = (global.SERIES && global.SERIES.closingCard) || {};
  var FADE = typeof cc.fadeSec === 'number' ? cc.fadeSec : 0.5;  // seconds to fade in
  var HOLD = typeof cc.holdSec === 'number' ? cc.holdSec : 3.0;  // seconds fully visible

  var OPEN_MIN_HOLD = 3.0;  // the opening card is held at least this long, so the title can be read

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

  /**
   * Adds the opening card at t0 and returns the time the next scene may start. The card is fully visible at t0 (frame 0 is
   * the thumbnail), held until `until` (the end of the spoken promise) but at least OPEN_MIN_HOLD seconds, then faded out
   * over FADE. It covers y 0-930, so the caption band (y 940-1040) stays clear for the spoken promise.
   * @param {HTMLElement} stage the 1920x1080 stage element
   * @param {object} tl the GSAP master timeline
   * @param {number} t0 when the card starts (0)
   * @param {number} until when the spoken promise ends
   */
  function opening(stage, tl, t0, until) {
    var o = global.POST && global.POST.opening;
    if (!o || !o.title || !o.promise) throw new Error('SeriesCards: window.POST.opening is missing; load shared/post.js first (node tools/cards.mjs --post <slug>)');
    var card = el('div', 'position:absolute;left:0;top:0;width:1920px;height:930px;background:var(--yz-ink);opacity:1', stage);
    card.setAttribute('data-series-card', 'opening');
    var box = el('div', 'position:absolute;left:0;top:90px;width:1920px;height:810px;display:flex;flex-direction:column;' +
      'align-items:center;justify-content:center;text-align:center', card);
    el('div', 'max-width:1600px;font-family:var(--yz-font-display);font-size:88px;line-height:1.1;font-weight:var(--yz-w-med);color:var(--yz-fg)', box, o.title);
    el('div', 'width:120px;height:3px;background:var(--yz-signal);margin:44px 0', box);
    el('div', 'max-width:1500px;font-family:var(--yz-font-display);font-size:44px;line-height:1.3;color:var(--yz-fg)', box, o.promise);
    var end = Math.max(typeof until === 'number' ? until : 0, t0 + OPEN_MIN_HOLD);
    tl.to(card, { opacity: 0, duration: FADE }, end);
    return end + FADE;
  }

  global.SeriesCards = { closing: closing, opening: opening, FADE: FADE, HOLD: HOLD, OPEN_MIN_HOLD: OPEN_MIN_HOLD };
})(typeof window !== 'undefined' ? window : globalThis);
