/*
 * Shared scaffolding: canvas auto-scale-to-fit, local-font presence check
 * (falls back to system-ui silently at the CSS level per the token file's
 * own font stack — but per the build spec, that fallback must never be
 * silent to the console), and a small transport-control builder for
 * scrubbing a paused GSAP timeline.
 */
(function (global) {
  function fitCanvasToViewport(canvasEl) {
    function resize() {
      var w = window.innerWidth;
      var h = window.innerHeight;
      var scale = Math.min(w / 1920, h / 1080);
      canvasEl.style.transform = 'scale(' + scale + ')';
    }
    window.addEventListener('resize', resize);
    resize();
  }

  function checkLocalFonts() {
    // document.fonts.check() is not a reliable presence test — Chromium
    // resolves it true even for names with no matching face, since it only
    // confirms *something* is renderable, not that the named face loaded.
    // The reliable, deterministic check is structural: does this build
    // declare an @font-face for the name at all? It never does here, since
    // no local Geist / Geist Mono woff2 files exist in this project.
    var labels = ['Geist', 'Geist Mono'];
    labels.forEach(function (label) {
      var declared = false;
      try {
        for (var i = 0; i < document.styleSheets.length && !declared; i++) {
          var rules;
          try {
            rules = document.styleSheets[i].cssRules;
          } catch (e) {
            continue; // cross-origin sheet; cannot introspect, assume not declared
          }
          for (var j = 0; j < rules.length; j++) {
            var r = rules[j];
            if (
              r.type === CSSRule.FONT_FACE_RULE &&
              r.style.getPropertyValue('font-family').replace(/["']/g, '').trim() === label
            ) {
              declared = true;
              break;
            }
          }
        }
      } catch (e) {
        declared = false;
      }
      if (!declared) {
        console.warn(
          '[HyperFrames] Local font "' +
            label +
            '" is not declared via @font-face in this build (no woff2 file present) — falling back to system-ui per personal_tokens_v1_0.css.'
        );
      }
    });
  }

  function buildTransport(rootEl, timeline, totalDuration) {
    var wrap = document.createElement('div');
    wrap.className = 'hf-controls';

    var playBtn = document.createElement('button');
    playBtn.textContent = 'Play';

    var slider = document.createElement('input');
    slider.type = 'range';
    slider.min = '0';
    slider.max = String(totalDuration);
    slider.step = '0.01';
    slider.value = '0';

    var timeLabel = document.createElement('span');
    timeLabel.className = 'hf-time';
    timeLabel.textContent = '0.000 / ' + totalDuration.toFixed(3);

    wrap.appendChild(playBtn);
    wrap.appendChild(slider);
    wrap.appendChild(timeLabel);
    rootEl.appendChild(wrap);

    var playing = false;

    function updateLabel() {
      var t = timeline.time();
      timeLabel.textContent = t.toFixed(3) + ' / ' + totalDuration.toFixed(3);
      slider.value = String(t);
    }

    playBtn.addEventListener('click', function () {
      playing = !playing;
      if (playing) {
        if (timeline.time() >= totalDuration - 0.01) {
          timeline.seek(0);
        }
        timeline.play();
        playBtn.textContent = 'Pause';
      } else {
        timeline.pause();
        playBtn.textContent = 'Play';
      }
    });

    slider.addEventListener('input', function () {
      timeline.pause();
      playing = false;
      playBtn.textContent = 'Play';
      timeline.seek(parseFloat(slider.value));
      updateLabel();
    });

    timeline.eventCallback('onUpdate', updateLabel);
    timeline.eventCallback('onComplete', function () {
      playing = false;
      playBtn.textContent = 'Play';
    });

    return { updateLabel: updateLabel };
  }

  function tokenSeconds(varName) {
    var raw = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
    if (!raw) return 0;
    if (raw.slice(-2) === 'ms') return parseFloat(raw) / 1000;
    if (raw.slice(-1) === 's') return parseFloat(raw);
    return parseFloat(raw);
  }

  function token(varName) {
    return getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
  }

  function registerTokenEases() {
    if (typeof CustomEase === 'undefined') {
      console.warn('[HyperFrames] CustomEase plugin missing — falling back to gsap default eases.');
      return;
    }
    gsap.registerPlugin(CustomEase);
    function make(varName, name) {
      var raw = token(varName);
      var m = raw.match(/cubic-bezier\(([^)]+)\)/);
      if (!m) return;
      var p = m[1].split(',').map(function (s) {
        return parseFloat(s.trim());
      });
      CustomEase.create(name, 'M0,0 C' + p[0] + ',' + p[1] + ' ' + p[2] + ',' + p[3] + ' 1,1');
    }
    make('--yz-ease', 'yzEase');
    make('--yz-ease-in', 'yzEaseIn');
  }

  global.HF = global.HF || {};
  global.HF.fitCanvasToViewport = fitCanvasToViewport;
  global.HF.checkLocalFonts = checkLocalFonts;
  global.HF.buildTransport = buildTransport;
  global.HF.tokenSeconds = tokenSeconds;
  global.HF.token = token;
  global.HF.registerTokenEases = registerTokenEases;
  global.HF.scenes = global.HF.scenes || {};
})(window);
