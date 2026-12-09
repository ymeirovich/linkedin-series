/*
 * Scene 1 [Foundation]: The question
 * Visual Direction: full-bleed --yz-ink, one centred line, --yz-font-display
 * 500, --yz-fg, ~96px. Question mark set in --yz-signal. Nothing else in
 * frame. Hold on black 400ms before type appears.
 *
 * Beat 1 (settle @ SRT cue 1 end): line fades up, 420ms, --yz-ease.
 * Beat 2 (settle @ SRT cue 2 end): question mark strikes to --yz-signal, fast.
 * Beat 3 (settle @ SRT cue 4 end): full line dims to --yz-muted, holds.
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
      ';font-size:96px;line-height:1.15;color:var(--yz-fg);text-align:center;opacity:0;';
    line.textContent = 'What happens when the narration changes';

    var mark = document.createElement('span');
    mark.textContent = '?';
    mark.style.color = 'var(--yz-fg)';
    line.appendChild(mark);

    wrap.appendChild(line);
    container.appendChild(wrap);

    var easeBase = 'yzEase';
    var durSlow = HF.tokenSeconds('--yz-dur-slow'); // 420ms — Beat 1's fade duration
    var durFast = HF.tokenSeconds('--yz-dur-fast'); // 160ms — Beat 2's mark strike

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
      { color: HF.token('--yz-muted'), duration: durSlow, ease: easeBase },
      beats.b3.rel - durSlow
    );

    return { timeline: tl, duration: 10.271 };
  };
})(window.HF);
