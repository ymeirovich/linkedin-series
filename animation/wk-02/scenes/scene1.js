/*
 * Scene 1 [Foundation]: The question
 * Visual Direction: full-bleed --yz-ink, one centred line, --yz-font-display
 * 500, --yz-fg, ~92px. Question mark set in --yz-signal. Nothing else in
 * frame. Hold on black 400ms before type appears.
 *
 * Beat 1 (settle @ trigger "you find a mistake in a document"): line fades
 *   up, 420ms, --yz-ease (explicit duration per Beat Sheet).
 * Beat 2 (settle @ trigger "Do you fix the one you're looking at"):
 *   question mark strikes to --yz-signal, --yz-dur-fast.
 * Beat 3 (settle @ trigger "fix the one they're looking at"): full line
 *   dims to --yz-muted, holds. No explicit duration in the Beat Sheet, so
 *   this uses the Token Spec's default motion duration, --yz-dur-base.
 */
(function (HF) {
  HF.scenes.scene1 = function (container, beats) {
    var wrap = document.createElement('div');
    wrap.style.cssText =
      'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;' +
      'background:var(--yz-ink);padding:0 var(--yz-gutter);';

    var line = document.createElement('div');
    line.style.cssText =
      'font-family:var(--yz-font-display);font-weight:' +
      HF.token('--yz-w-med') +
      ';font-size:92px;line-height:1.15;color:var(--yz-fg);text-align:center;opacity:0;';
    line.appendChild(document.createTextNode('Which document is actually wrong'));

    var mark = document.createElement('span');
    mark.textContent = '?';
    mark.style.color = 'var(--yz-fg)';
    line.appendChild(mark);

    wrap.appendChild(line);
    container.appendChild(wrap);

    var easeBase = 'yzEase';
    var durSlow = HF.tokenSeconds('--yz-dur-slow'); // 420ms — Beat 1's fade, per Beat Sheet
    var durFast = HF.tokenSeconds('--yz-dur-fast'); // 160ms — Beat 2's mark strike
    var durBase = HF.tokenSeconds('--yz-dur-base'); // 240ms — Beat 3's dim, Token Spec default

    var tl = gsap.timeline();

    // Hold on black is implicit: nothing is drawn until the fade begins,
    // well past the required 400ms (fade starts at beats.b1.rel - durSlow).
    tl.to(
      line,
      { opacity: 1, duration: durSlow, ease: easeBase },
      beats.b1.rel - durSlow
    );

    tl.to(
      mark,
      { color: HF.token('--yz-signal'), duration: durFast, ease: easeBase },
      beats.b2.rel - durFast
    );

    tl.to(
      [line, mark],
      { color: HF.token('--yz-muted'), duration: durBase, ease: easeBase },
      beats.b3.rel - durBase
    );

    return { timeline: tl, duration: beats.b3.rel };
  };
})(window.HF);
