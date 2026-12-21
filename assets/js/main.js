/*
  main.js — small interactions, no framework.
  - thumbnails switch to video on hover (autoplay when visible on touch screens)
  - videos and figures open in BiggerPicture (MIT)
  - inline toggles for details / bibtex, "+N more" authors
  - project details in a <dialog>
  - light / dark theme
*/
(function () {
  'use strict';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var root = document.documentElement;
  var reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var canHover = matchMedia('(hover: hover) and (pointer: fine)').matches;

  /* ---------------- theme ---------------- */
  var themeMeta = $('meta[name="theme-color"]');
  function applyTheme(t) {
    root.dataset.theme = t;
    if (themeMeta) themeMeta.setAttribute('content', t === 'dark' ? '#151515' : '#ffffff');
  }
  var toggle = $('[data-theme-toggle]');
  if (toggle) toggle.addEventListener('click', function () {
    var next = root.dataset.theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('theme', next); } catch (e) { /* private mode */ }
    applyTheme(next);
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function (e) {
    var saved = null;
    try { saved = localStorage.getItem('theme'); } catch (err) { /* ignore */ }
    if (saved !== 'light' && saved !== 'dark') applyTheme(e.matches ? 'dark' : 'light');
  });
  applyTheme(root.dataset.theme === 'dark' ? 'dark' : 'light');

  /* ---------------- top bar: show the name once the big one scrolls away ---------------- */
  var topbar = $('[data-topbar]');
  var bigName = $('[data-name]');
  if (topbar && bigName && 'IntersectionObserver' in window) {
    new IntersectionObserver(function (entries) {
      topbar.classList.toggle('is-scrolled', !entries[0].isIntersecting);
    }, { rootMargin: '-46px 0px 0px 0px' }).observe(bigName);
  }

  /* ---------------- hover videos ---------------- */
  function play(thumb) {
    var v = $('video', thumb);
    if (!v) return;
    if (!v.getAttribute('src') && v.dataset.src) v.src = v.dataset.src;
    if (v.readyState < 3) thumb.classList.add('is-loading');
    try { v.currentTime = 0; } catch (e) { /* metadata not loaded yet */ }
    var p = v.play();
    if (p && p.catch) p.catch(function () { thumb.classList.remove('is-loading'); });
  }
  function stop(thumb) {
    var v = $('video', thumb);
    if (!v) return;
    v.pause();
    thumb.classList.remove('is-playing', 'is-loading');
  }
  var hoverHosts = $$('[data-hover-video]');
  hoverHosts.forEach(function (host) {
    var thumb = $('.thumb', host);
    var v = thumb && $('video', thumb);
    if (!v) return;
    v.addEventListener('playing', function () { thumb.classList.add('is-playing'); thumb.classList.remove('is-loading'); });
    if (canHover && !reduceMotion) {
      host.addEventListener('mouseenter', function () { play(thumb); });
      host.addEventListener('mouseleave', function () { stop(thumb); });
    }
  });
  var saveData = navigator.connection && navigator.connection.saveData;
  if (!canHover && !reduceMotion && !saveData && 'IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { if (e.isIntersecting) play(e.target); else stop(e.target); });
    }, { threshold: 0.7 });
    hoverHosts.forEach(function (host) { var t = $('.thumb', host); if (t && $('video', t)) io.observe(t); });
  }

  /* ---------------- lightbox ---------------- */
  var bp = window.BiggerPicture ? window.BiggerPicture({ target: document.body }) : null;
  function galleryItems(id) {
    var tpl = document.getElementById(id);
    if (!tpl) return [];
    return $$('figure', tpl.content).map(function (f) {
      return {
        sources: [{ src: f.dataset.src, type: 'video/mp4' }],
        thumb: f.dataset.poster,
        width: +f.dataset.w || 1280,
        height: +f.dataset.h || 720,
        caption: f.innerHTML.trim(),
        attr: { muted: '', loop: '', playsinline: '', controlslist: 'nodownload' }
      };
    });
  }
  function openGallery(id, fromEl) {
    var items = galleryItems(id);
    if (!items.length) return;
    if (!bp) { window.open(items[0].sources[0].src, '_blank', 'noopener'); return; }
    if (fromEl) items[0].element = fromEl;
    bp.open({ items: items, el: fromEl || undefined, intro: fromEl ? undefined : 'fadeup' });
  }
  $$('.thumb[data-gallery]').forEach(function (a) {
    a.addEventListener('click', function (e) {
      e.preventDefault();
      stop(a);
      openGallery(a.dataset.gallery, a);
    });
  });

  // No one-click downloads of the videos: the players hide their download button (controlslist="nodownload" here
  // and in the project dialogs), the thumbnails are buttons rather than links to the .mp4 files, and right-click
  // menus ("Save video as…") are off on videos and thumbnails. Someone determined can still get the files.
  document.addEventListener('contextmenu', function (e) {
    if (e.target.closest && e.target.closest('video, .thumb')) e.preventDefault();
  });
  $$('[data-gallery-open]').forEach(function (b) {
    b.addEventListener('click', function () {
      var paper = b.closest('.paper');
      var thumb = paper && $('.thumb', paper);
      if (thumb) stop(thumb);
      openGallery(b.dataset.galleryOpen, thumb);
    });
  });
  $$('.paper-extra .figure img').forEach(function (img) {
    img.addEventListener('click', function () {
      if (!bp) { window.open(img.currentSrc || img.src, '_blank', 'noopener'); return; }
      var cap = $('figcaption', img.closest('figure'));
      bp.open({
        items: [{
          img: img.currentSrc || img.src, thumb: img.currentSrc || img.src, alt: img.alt,
          width: img.naturalWidth || +img.getAttribute('width'), height: img.naturalHeight || +img.getAttribute('height'),
          caption: cap ? cap.innerHTML : '', element: img
        }],
        el: img
      });
    });
  });

  // the cover photo: open the whole picture (without the lightbox the link opens it). It fades up rather than
  // zooming from the cover, because the cover is a much wider crop and the zoom would stretch it.
  $$('a[data-photo]').forEach(function (a) {
    a.addEventListener('click', function (e) {
      if (!bp) return;
      e.preventDefault();
      bp.open({
        items: [{ img: a.href, alt: a.dataset.alt || '', width: +a.dataset.w, height: +a.dataset.h }],
        el: a, intro: 'fadeup'
      });
    });
  });

  /* ---------------- inline toggles (details, bibtex) ---------------- */
  $$('[data-toggle]').forEach(function (btn) {
    var panel = document.getElementById(btn.dataset.toggle);
    if (!panel) return;
    btn.addEventListener('click', function () {
      var open = panel.hidden;
      panel.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
    });
  });
  $$('[data-copy]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var code = $('code', btn.parentNode);
      if (!code || !navigator.clipboard) return;
      navigator.clipboard.writeText(code.textContent).then(function () {
        btn.textContent = 'copied';
        setTimeout(function () { btn.textContent = 'copy'; }, 1500);
      });
    });
  });

  /* ---------------- "+N more" authors ---------------- */
  $$('[data-authors]').forEach(function (p) {
    var more = $('.authors-more', p);
    if (!more) return;
    var n = more.textContent.split(',').filter(function (s) { return s.trim(); }).length;
    var wrap = document.createElement('span');
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'linklike';
    btn.textContent = '+' + n + ' more';
    btn.setAttribute('aria-label', 'Show ' + n + ' more authors');
    wrap.appendChild(btn);
    wrap.appendChild(document.createTextNode(', '));
    more.parentNode.insertBefore(wrap, more);
    btn.addEventListener('click', function () {
      p.classList.add('is-expanded');
      wrap.remove();
    });
  });

  /* ---------------- project details dialog ---------------- */
  var modal = $('[data-modal]');
  var modalContent = $('[data-modal-content]');
  function cleanupModal() {
    root.style.overflow = '';
    $$('video', modal).forEach(function (v) { v.pause(); });
  }
  function closeModal() { if (modal.open) modal.close(); cleanupModal(); }
  if (modal && modal.showModal) {
    $$('[data-project]').forEach(function (b) {
      b.addEventListener('click', function () {
        var tpl = document.getElementById(b.dataset.project);
        if (!tpl) return;
        modalContent.replaceChildren(tpl.content.cloneNode(true));
        var h = $('h2', modalContent);
        modal.setAttribute('aria-label', h ? h.textContent : 'Project details');
        modal.showModal();
        modal.scrollTop = 0;
        root.style.overflow = 'hidden';
        $$('video', modalContent).forEach(function (v) {
          v.muted = true;
          if (reduceMotion) { v.removeAttribute('autoplay'); v.pause(); return; }
          var p = v.play(); if (p && p.catch) p.catch(function () { /* autoplay blocked */ });
        });
      });
    });
    modal.addEventListener('close', cleanupModal);   // Esc key closes through here
    modal.addEventListener('click', function (e) { if (e.target === modal) closeModal(); });
    $('[data-modal-close]', modal).addEventListener('click', closeModal);
  }

  /* ---------------- MuJoCo grasping demo (loaded lazily) ---------------- */
  var simHost = $('[data-sim]');
  if (simHost) {
    var simStatus = $('[data-sim-status]', simHost);
    var simStartBtn = $('[data-sim-start]', simHost);
    var simStarted = false;
    var canRunSim = (function () {
      if (typeof WebAssembly !== 'object') return false;
      try { var c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; }
    })();
    var startSim = function () {
      if (simStarted) return;
      simStarted = true;
      simStartBtn.hidden = true;
      simStatus.textContent = 'Loading MuJoCo…';
      import(new URL('assets/sim/grasp-widget.js', document.baseURI).href)
        .then(function (mod) { return mod.mountGraspWidget(simHost, { reducedMotion: reduceMotion }); })
        .then(function () {
          simHost.classList.add('is-live');
          simStatus.textContent = '';
          var poster = $('.sim-poster', simHost);   // drop the static image once the live view has faded in
          if (poster) setTimeout(function () { poster.remove(); }, 900);
        })
        .catch(function (err) { simStatus.textContent = 'The simulation could not start in this browser.'; console.warn(err); });
    };
    if (!canRunSim) {
      simStatus.textContent = '';
    } else if (!canHover || saveData || reduceMotion) {
      simStartBtn.hidden = false;           // phones, data saver, reduced motion: start on request
      simStartBtn.addEventListener('click', startSim);
    } else {
      var whenVisible = function () {
        var r = simHost.getBoundingClientRect();
        if (r.top < window.innerHeight && r.bottom > 0) { startSim(); return; }   // already on screen
        if (!('IntersectionObserver' in window)) { startSim(); return; }
        var sio = new IntersectionObserver(function (es) {
          if (es[0].isIntersecting) { sio.disconnect(); startSim(); }
        });
        sio.observe(simHost);
      };
      if (document.readyState === 'complete') setTimeout(whenVisible, 200);
      else window.addEventListener('load', function () { setTimeout(whenVisible, 200); });
    }
  }
})();
