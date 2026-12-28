/* «Вирсавия» — интерактив без библиотек.
   Меню, шторка документов, лайтбокс, видео-отзывы, появления секций. */
(() => {
  'use strict';

  const doc = document;
  const root = doc.documentElement;
  const body = doc.body;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const CLOSE_TRANSITION_FALLBACK = 380;

  const FOCUSABLE = [
    'a[href]',
    'button:not([disabled])',
    'video[controls]',
    'input:not([disabled])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])'
  ].join(',');

  const $ = (selector, context = doc) => context.querySelector(selector);
  const $$ = (selector, context = doc) => Array.from(context.querySelectorAll(selector));

  /* ------------------------------------------------------------------------
     Общий менеджер слоёв: фокус-трап, инертность фона, блокировка скролла
     ------------------------------------------------------------------------ */
  const layers = new Map();
  const layerStack = [];
  let pageScrollLocked = false;

  function initLayer(el) {
    if (!el || layers.has(el)) return layers.get(el);
    const state = {
      el,
      panel: $('[data-dialog-panel]', el),
      opener: null,
      initialFocus: null,
      isOpen: false,
      hideTimer: 0,
      onClose: null
    };
    layers.set(el, state);
    if (!state.panel) state.panel = el;
    return state;
  }

  function getFocusable(container) {
    return $$(FOCUSABLE, container).filter((el) => {
      if (el.closest('[inert]')) return false;
      if (!el.getClientRects().length) return false;
      return window.getComputedStyle(el).visibility !== 'hidden';
    });
  }

  function lockPageScroll() {
    if (pageScrollLocked) return;
    pageScrollLocked = true;
    const scrollbarWidth = window.innerWidth - root.clientWidth;
    if (scrollbarWidth > 0) {
      body.style.paddingRight = `${scrollbarWidth}px`;
    }
    root.classList.add('scroll-locked');
  }

  function unlockPageScroll() {
    if (!pageScrollLocked) return;
    pageScrollLocked = false;
    root.classList.remove('scroll-locked');
    body.style.paddingRight = '';
  }

  function syncBackground() {
    const hasLayers = layerStack.length > 0;
    const top = hasLayers ? layerStack[layerStack.length - 1].el : null;

    Array.from(body.children).forEach((child) => {
      if (child.tagName === 'SCRIPT' || child.tagName === 'STYLE' || child.tagName === 'LINK') return;

      if (child.classList.contains('dialog-layer')) {
        const state = layers.get(child);
        if (state && state.isOpen) {
          const isTop = child === top;
          child.inert = !isTop;
          if (isTop) child.removeAttribute('aria-hidden');
          else child.setAttribute('aria-hidden', 'true');
        } else {
          child.inert = true;
          child.setAttribute('aria-hidden', 'true');
        }
      } else {
        child.inert = hasLayers;
      }
    });
  }

  function focusInitial(state) {
    if (!state.isOpen) return;
    const explicit = $('[data-autofocus]', state.panel);
    const focusables = getFocusable(state.panel);
    const target = state.initialFocus && state.initialFocus.isConnected
      ? state.initialFocus
      : explicit || focusables[0] || state.panel;

    if (target && typeof target.focus === 'function') {
      target.focus({ preventScroll: true });
    }
  }

  function openLayer(el, options = {}) {
    if (!el) return;
    const state = initLayer(el);
    if (state.isOpen) return;

    const opener = options.opener instanceof Element ? options.opener : null;
    state.opener = opener;
    state.initialFocus = options.initialFocus || null;
    state.onClose = typeof options.onClose === 'function' ? options.onClose : null;
    state.isOpen = true;

    if (state.hideTimer) {
      window.clearTimeout(state.hideTimer);
      state.hideTimer = 0;
    }

    el.hidden = false;
    el.removeAttribute('inert');
    el.setAttribute('aria-hidden', 'false');
    if (opener && opener.hasAttribute('aria-expanded')) {
      opener.setAttribute('aria-expanded', 'true');
    }

    layerStack.push(state);
    lockPageScroll();
    syncBackground();

    if (options.onOpen) options.onOpen();

    window.requestAnimationFrame(() => {
      if (!state.isOpen) return;
      el.classList.add('is-open');
      window.requestAnimationFrame(() => focusInitial(state));
    });
  }

  function closeLayer(el, options = {}) {
    const state = layers.get(el);
    if (!state || !state.isOpen) return;

    state.isOpen = false;
    const stackIndex = layerStack.indexOf(state);
    if (stackIndex !== -1) layerStack.splice(stackIndex, 1);

    if (state.hideTimer) {
      window.clearTimeout(state.hideTimer);
      state.hideTimer = 0;
    }

    el.classList.remove('is-open');
    el.inert = true;
    el.setAttribute('aria-hidden', 'true');

    const opener = state.opener;
    if (opener && opener.hasAttribute('aria-expanded')) {
      opener.setAttribute('aria-expanded', 'false');
    }
    state.opener = null;

    if (typeof state.onClose === 'function') {
      const callback = state.onClose;
      state.onClose = null;
      callback();
    }

    syncBackground();
    if (!layerStack.length) unlockPageScroll();

    const shouldRestore = options.restoreFocus !== false;
    if (shouldRestore && opener && opener.isConnected && opener.getClientRects().length) {
      opener.focus({ preventScroll: true });
    }

    const delay = reduceMotion.matches ? 20 : CLOSE_TRANSITION_FALLBACK;
    state.hideTimer = window.setTimeout(() => {
      if (!state.isOpen) {
        el.hidden = true;
        el.inert = true;
        el.setAttribute('aria-hidden', 'true');
      }
      state.hideTimer = 0;
    }, delay);
  }

  function trapTab(event, state) {
    const focusables = getFocusable(state.panel);
    if (!focusables.length) {
      event.preventDefault();
      state.panel.focus({ preventScroll: true });
      return;
    }

    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = doc.activeElement;
    const insidePanel = state.panel.contains(active);

    if (event.shiftKey) {
      if (!insidePanel || active === first) {
        event.preventDefault();
        last.focus({ preventScroll: true });
      }
    } else if (!insidePanel || active === last) {
      event.preventDefault();
      first.focus({ preventScroll: true });
    }
  }

  function topLayer() {
    return layerStack.length ? layerStack[layerStack.length - 1] : null;
  }

  $$('.dialog-layer').forEach(initLayer);
  syncBackground();

  /* ------------------------------------------------------------------------
     Мобильное меню
     ------------------------------------------------------------------------ */
  const mobileMenu = $('[data-mobile-menu]');
  const menuToggles = $$('[data-menu-toggle]');

  function closeMenuForNavigation(restoreFocus) {
    if (mobileMenu && mobileMenu.classList.contains('is-open')) {
      closeLayer(mobileMenu, { restoreFocus });
    }
  }

  if (mobileMenu) {
    const menuPanel = $('[data-dialog-panel]', mobileMenu);

    menuToggles.forEach((toggle) => {
      toggle.addEventListener('click', () => {
        openLayer(mobileMenu, {
          opener: toggle,
          panel: menuPanel,
          initialFocus: $('[data-autofocus]', mobileMenu)
        });
      });
    });

    mobileMenu.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;

      const link = target.closest('a');
      if (!link) return;

      const href = link.getAttribute('href') || '';
      const opensNewContext = link.target === '_blank' || href.startsWith('tel:') || href.startsWith('mailto:');

      if (opensNewContext) {
        closeMenuForNavigation(true);
        return;
      }

      if (href.startsWith('#') && href.length > 1) {
        const destination = doc.getElementById(href.slice(1));
        closeMenuForNavigation(false);

        if (destination) {
          const heading = $('h1, h2', destination);
          if (heading) {
            if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
            window.requestAnimationFrame(() => heading.focus({ preventScroll: true }));
          }
        }
        return;
      }

      closeMenuForNavigation(false);
    });

    let resizeFrame = 0;
    window.addEventListener('resize', () => {
      if (resizeFrame) return;
      resizeFrame = window.requestAnimationFrame(() => {
        resizeFrame = 0;
        if (window.innerWidth >= 1200 && mobileMenu.classList.contains('is-open')) {
          closeLayer(mobileMenu, { restoreFocus: false });
        }
      });
    }, { passive: true });
  }

  /* ------------------------------------------------------------------------
     Закрытие слоёв: кнопки, фон, Esc
     ------------------------------------------------------------------------ */
  doc.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    const opener = target.closest('[data-open-layer]');
    if (opener) {
      const layer = doc.getElementById(opener.getAttribute('data-open-layer'));
      if (layer) {
        openLayer(layer, { opener });
      }
      return;
    }

    const closer = target.closest('[data-close-layer]');
    if (closer) {
      const layer = closer.closest('.dialog-layer');
      if (layer) closeLayer(layer);
    }
  });

  /* ------------------------------------------------------------------------
     Лайтбокс: сертификаты, галерея, скриншоты отзывов
     ------------------------------------------------------------------------ */
  const lightbox = doc.getElementById('lightbox');
  let lightboxItems = [];
  let lightboxIndex = 0;
  let lightboxGroup = '';

  if (lightbox) {
    const lightboxPanel = $('[data-dialog-panel]', lightbox);
    const lightboxImage = $('[data-lightbox-image]', lightbox);
    const lightboxTitle = $('[data-lightbox-title]', lightbox);
    const lightboxCaption = $('[data-lightbox-caption]', lightbox);
    const lightboxCounter = $('[data-lightbox-counter]', lightbox);
    const lightboxPrev = $('[data-lightbox-prev]', lightbox);
    const lightboxNext = $('[data-lightbox-next]', lightbox);

    const showLightboxItem = () => {
      if (!lightboxItems.length) return;
      const trigger = lightboxItems[lightboxIndex];
      const image = $('img', trigger);
      const title = trigger.dataset.lightboxTitle || '';
      const caption = trigger.dataset.lightboxCaption || (image ? image.alt : '');
      const source = image ? image.getAttribute('src') : trigger.dataset.lightboxSrc;

      if (source) lightboxImage.src = source;
      lightboxImage.alt = (image && image.alt) || title || caption || 'Изображение';
      lightboxTitle.textContent = title;
      lightboxCaption.textContent = caption;
      lightboxCounter.textContent = `${lightboxIndex + 1} / ${lightboxItems.length}`;

      const multiple = lightboxItems.length > 1;
      lightboxPrev.hidden = !multiple;
      lightboxNext.hidden = !multiple;
    };

    const stepLightbox = (step) => {
      if (!lightboxItems.length) return;
      lightboxIndex = (lightboxIndex + step + lightboxItems.length) % lightboxItems.length;
      showLightboxItem();
    };

    const openLightbox = (group, trigger) => {
      const items = $$('[data-lightbox]').filter((el) => el.dataset.lightbox === group);
      if (!items.length) return;
      lightboxGroup = group;
      lightboxItems = items;
      lightboxIndex = items.indexOf(trigger);
      if (lightboxIndex < 0) lightboxIndex = 0;
      showLightboxItem();
      openLayer(lightbox, {
        opener: trigger,
        panel: lightboxPanel,
        initialFocus: $('[data-autofocus]', lightbox)
      });
    };

    doc.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      const trigger = target.closest('[data-lightbox]');
      if (!trigger || !trigger.dataset.lightbox) return;
      event.preventDefault();
      openLightbox(trigger.dataset.lightbox, trigger);
    });

    lightboxPrev.addEventListener('click', () => stepLightbox(-1));
    lightboxNext.addEventListener('click', () => stepLightbox(1));

    let touchStartX = null;
    let touchStartY = null;
    lightboxPanel.addEventListener('touchstart', (event) => {
      if (event.touches.length !== 1) return;
      touchStartX = event.touches[0].clientX;
      touchStartY = event.touches[0].clientY;
    }, { passive: true });

    lightboxPanel.addEventListener('touchend', (event) => {
      if (touchStartX === null || !event.changedTouches.length) return;
      const deltaX = event.changedTouches[0].clientX - touchStartX;
      const deltaY = event.changedTouches[0].clientY - touchStartY;
      touchStartX = null;
      touchStartY = null;
      if (Math.abs(deltaX) > 48 && Math.abs(deltaX) > Math.abs(deltaY) * 1.2) {
        stepLightbox(deltaX < 0 ? 1 : -1);
      }
    }, { passive: true });

    lightbox.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        stepLightbox(-1);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        stepLightbox(1);
      }
    });
  }

  /* ------------------------------------------------------------------------
     Видео-отзывы
     ------------------------------------------------------------------------ */
  const videoModal = doc.getElementById('video-modal');
  const videoTriggers = $$('[data-video-src]');

  if (videoModal && videoTriggers.length) {
    const videoPanel = $('[data-dialog-panel]', videoModal);
    const player = $('[data-video-player]', videoModal);
    const videoCounter = $('[data-video-counter]', videoModal);
    const videoPrev = $('[data-video-prev]', videoModal);
    const videoNext = $('[data-video-next]', videoModal);
    let videoIndex = 0;

    const videoItems = videoTriggers.map((trigger) => ({
      src: trigger.dataset.videoSrc,
      poster: trigger.dataset.videoPoster || '',
      duration: trigger.dataset.videoDuration || ''
    }));

    const resetPlayer = () => {
      player.pause();
      try {
        player.currentTime = 0;
      } catch (error) {
        /* источник может быть уже сброшен */
      }
      player.removeAttribute('src');
      player.removeAttribute('poster');
      player.preload = 'none';
      player.load();
    };

    const showVideo = (index) => {
      videoIndex = (index + videoItems.length) % videoItems.length;
      const item = videoItems[videoIndex];

      player.pause();
      try {
        player.currentTime = 0;
      } catch (error) {
        /* нет источника */
      }
      player.removeAttribute('src');
      player.removeAttribute('poster');
      player.load();

      player.poster = item.poster;
      player.src = item.src;
      player.preload = 'metadata';
      player.load();

      const playPromise = player.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => { /* пользователь может запустить видео кнопкой Play */ });
      }

      videoCounter.textContent = `${videoIndex + 1} / ${videoItems.length}`;
      videoPrev.disabled = videoItems.length < 2;
      videoNext.disabled = videoItems.length < 2;
    };

    const openVideo = (trigger) => {
      const index = videoTriggers.indexOf(trigger);
      videoCounter.textContent = `${Math.max(index, 0) + 1} / ${videoItems.length}`;
      openLayer(videoModal, {
        opener: trigger,
        panel: videoPanel,
        initialFocus: $('[data-autofocus]', videoModal),
        onClose: resetPlayer
      });
      showVideo(index < 0 ? 0 : index);
    };

    doc.addEventListener('click', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      const trigger = target.closest('[data-video-src]');
      if (trigger) {
        event.preventDefault();
        openVideo(trigger);
      }
    });

    videoPrev.addEventListener('click', () => showVideo(videoIndex - 1));
    videoNext.addEventListener('click', () => showVideo(videoIndex + 1));

    videoModal.addEventListener('keydown', (event) => {
      if (doc.activeElement === player) return;
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        showVideo(videoIndex - 1);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        showVideo(videoIndex + 1);
      }
    });
  }

  /* ------------------------------------------------------------------------
     Клавиатура: Esc и фокус-трап для верхнего слоя
     ------------------------------------------------------------------------ */
  doc.addEventListener('keydown', (event) => {
    const top = topLayer();
    if (!top) return;

    if (event.key === 'Escape') {
      event.preventDefault();
      closeLayer(top.el);
      return;
    }

    if (event.key === 'Tab') {
      trapTab(event, top);
    }
  });

  window.addEventListener('pagehide', () => {
    while (topLayer()) {
      closeLayer(topLayer().el, { restoreFocus: false });
    }
  });

  /* ------------------------------------------------------------------------
     Шапка, кнопка «Наверх», мягкие появления
     ------------------------------------------------------------------------ */
  const header = $('[data-header]');
  const toTop = $('[data-to-top]');
  let scrollFrame = 0;

  function updateOnScroll() {
    scrollFrame = 0;
    const y = window.scrollY || 0;
    if (header) header.classList.toggle('is-scrolled', y > 12);
    if (toTop) {
      const nearBottom = y + window.innerHeight >= root.scrollHeight - 560;
      toTop.hidden = (y < 600 || nearBottom) && doc.activeElement !== toTop;
    }
  }

  function requestScrollUpdate() {
    if (scrollFrame) return;
    scrollFrame = window.requestAnimationFrame(updateOnScroll);
  }

  window.addEventListener('scroll', requestScrollUpdate, { passive: true });
  updateOnScroll();

  if (toTop) {
    toTop.addEventListener('focus', requestScrollUpdate);
    toTop.addEventListener('blur', requestScrollUpdate);
    toTop.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: reduceMotion.matches ? 'auto' : 'smooth' });
      if (header) {
        const brand = $('.brand', header);
        if (brand) {
          brand.focus({ preventScroll: true });
          window.requestAnimationFrame(requestScrollUpdate);
        }
      }
    });
  }

  const revealElements = $$('.reveal');
  if (revealElements.length) {
    const showAll = () => revealElements.forEach((el) => el.classList.add('is-visible'));

    if (reduceMotion.matches || !('IntersectionObserver' in window)) {
      showAll();
    } else {
      const initialViewportHeight = window.innerHeight || root.clientHeight;
      const deferredReveals = [];

      revealElements.forEach((el) => {
        const rect = el.getBoundingClientRect();
        if (rect.top < initialViewportHeight * 0.96 && rect.bottom > 0) {
          el.classList.add('is-visible');
        } else {
          deferredReveals.push(el);
        }
      });

      // Скрываем только те блоки, которые ещё не попали в экран.
      root.classList.add('reveal-ready');

      const revealObserver = new IntersectionObserver((entries, observer) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          }
        });
      }, { rootMargin: '0px 0px -8% 0px', threshold: 0.05 });

      deferredReveals.forEach((el) => revealObserver.observe(el));

      if (typeof reduceMotion.addEventListener === 'function') {
        reduceMotion.addEventListener('change', (event) => {
          if (event.matches) {
            showAll();
            revealObserver.disconnect();
          }
        });
      }
    }
  }
})();
