/* Shared cards for every series video, built on problem -> solution.
 * opening(): the problem the learner wants solved (large) and the value proposition (the promise), with the title as a small label.
 *   On screen from t0 and spoken first: the narration's first two sentences are the problem, then the promise.
 * closing(): the problem and solution restated (the recap, spoken last), then "For more information, visit my Substack."
 *   with the address and the author's name. The card fades in as the recap starts.
 * The address comes from window.SERIES (shared/series.js), which tools/cards.mjs writes from config/series.json.
 * The opening and the recap come from window.POST (shared/post.js), which tools/cards.mjs writes from the post's `opening`
 * {title, problem, promise} and `closing` {recap} entries.
 * A composition holds a copy of this file; never edit the copy — change this file and re-run tools/cards.mjs.
 *
 * Wiring, in a composition's index.html, after the scenes and captions are on the master timeline:
 *   <script src="shared/series.js"></script>
 *   <script src="shared/post.js"></script>
 *   <script src="shared/series-cards.js"></script>
 *   const open = SeriesCards.opening(stage, master, 0, T.beats.s02);            // until = start of the promise's successor
 *   // the first scene starts at `open`
 *   const end = SeriesCards.closing(stage, master, T.beats.s<recap>, T.total);  // starts at the recap sentence
 *   master.set({}, {}, end); window.__dur = end;   // and clamp __seek to `end`
 *
 * Rules it keeps: --yz tokens only; no text under 26px; content inside y 90-900; nothing in the caption band (y 940-1040).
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
   * Adds the closing card to the timeline at t0 and returns the time the video should end. The card shows the recap (the
   * problem and the solution), the Substack line and the address. It covers y 0-930, so the caption band stays clear for the
   * spoken recap. It fades in over FADE from t0 (the start of the recap sentence) and is held HOLD seconds after `until`.
   * @param {HTMLElement} stage the 1920x1080 stage element
   * @param {object} tl the GSAP master timeline
   * @param {number} t0 when the card starts (the start of the recap sentence; the end of the last scene when there is no recap)
   * @param {number} [until] when the narration ends; without it the card ends at t0 + FADE + HOLD
   */
  function closing(stage, tl, t0, until) {
    var s = global.SERIES;
    if (!s || !s.host) throw new Error('SeriesCards: window.SERIES is missing; load shared/series.js first');
    var c = global.POST && global.POST.closing;
    var card = el('div', 'position:absolute;left:0;top:0;width:1920px;height:930px;background:var(--yz-ink);opacity:0', stage);
    card.setAttribute('data-series-card', 'closing');
    var box = el('div', 'position:absolute;left:0;top:90px;width:1920px;height:810px;display:flex;flex-direction:column;' +
      'align-items:center;justify-content:center;text-align:center', card);
    if (c && c.recap) {
      el('div', 'max-width:1500px;font-family:var(--yz-font-display);font-size:52px;line-height:1.25;font-weight:var(--yz-w-med);color:var(--yz-fg)', box, c.recap);
      el('div', 'width:120px;height:3px;background:var(--yz-signal);margin:40px 0', box);
    }
    el('div', 'font-family:var(--yz-font-display);font-size:40px;color:var(--yz-fg)', box, 'For more information, visit my Substack.');
    el('div', 'font-family:var(--yz-font-mono);font-size:44px;letter-spacing:.04em;color:var(--yz-signal);margin-top:28px', box, s.host);
    if (s.author) el('div', 'font-family:var(--yz-font-display);font-size:32px;color:var(--yz-fg);margin-top:20px', box, s.author);
    tl.to(card, { opacity: 1, duration: FADE }, t0);
    return Math.max(typeof until === 'number' ? until : t0, t0) + FADE + HOLD;
  }

  /**
   * Adds the opening card at t0 and returns the time the next scene may start. The card shows the problem (large) and the
   * promise, with the title as a small label. It is fully visible at t0 (frame 0 is the thumbnail), held until `until` (the end
   * of the spoken promise) but at least OPEN_MIN_HOLD seconds, then faded out over FADE. It covers y 0-930, so the caption band
   * (y 940-1040) stays clear for the spoken problem and promise.
   * @param {HTMLElement} stage the 1920x1080 stage element
   * @param {object} tl the GSAP master timeline
   * @param {number} t0 when the card starts (0)
   * @param {number} until when the spoken promise ends
   */
  function opening(stage, tl, t0, until) {
    var o = global.POST && global.POST.opening;
    if (!o || !o.problem || !o.promise) throw new Error('SeriesCards: window.POST.opening {problem, promise} is missing; load shared/post.js first (node tools/cards.mjs --post <slug>)');
    var card = el('div', 'position:absolute;left:0;top:0;width:1920px;height:930px;background:var(--yz-ink);opacity:1', stage);
    card.setAttribute('data-series-card', 'opening');
    var box = el('div', 'position:absolute;left:0;top:90px;width:1920px;height:810px;display:flex;flex-direction:column;' +
      'align-items:center;justify-content:center;text-align:center', card);
    if (o.title) el('div', 'max-width:1500px;font-family:var(--yz-font-mono);font-size:32px;letter-spacing:.06em;color:var(--yz-signal);margin-bottom:40px', box, o.title);
    el('div', 'max-width:1600px;font-family:var(--yz-font-display);font-size:88px;line-height:1.1;font-weight:var(--yz-w-med);color:var(--yz-fg)', box, o.problem);
    el('div', 'width:120px;height:3px;background:var(--yz-signal);margin:44px 0', box);
    el('div', 'max-width:1500px;font-family:var(--yz-font-display);font-size:44px;line-height:1.3;color:var(--yz-fg)', box, o.promise);
    var end = Math.max(typeof until === 'number' ? until : 0, t0 + OPEN_MIN_HOLD);
    tl.to(card, { opacity: 0, duration: FADE }, end);
    return end + FADE;
  }

  global.SeriesCards = { closing: closing, opening: opening, FADE: FADE, HOLD: HOLD, OPEN_MIN_HOLD: OPEN_MIN_HOLD };
})(typeof window !== 'undefined' ? window : globalThis);
