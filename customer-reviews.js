/**
 * Muslim Abaya — Premium Pro client reviews (real Messenger / WhatsApp screenshots).
 */
(function (global) {
  var VERSION = "20261003tt";
  var SKIP_PATH =
    /^\/(checkout|signin|signup|thank-you|success|privacy|terms|refund|reviews)(\/|$)/i;

  // Real chat screenshots. Customer names, photos, numbers and parcel labels are left out or blurred before the
  // picture is added here; `text` is the customer's own message (spelled in Bangla), nothing added to it.
  var REVIEWS = [
    { platform: "Messenger", image: "assets/reviews/chat-1.webp", w: 476, h: 432,
      text: "আগেরগুলো পাইছি, অনেক সুন্দর হইছে, ওগুলোর কাপড়ও soft ❤️" },
    { platform: "Messenger", image: "assets/reviews/chat-2.webp", w: 720, h: 482,
      text: "আলহামদুলিল্লাহ ড্রেসগুলো এত সুন্দর মাশাআল্লাহ, কাপড় অনেক soft... অনেক ভালো" },
    { platform: "WhatsApp", image: "assets/reviews/chat-3.webp", w: 720, h: 325,
      text: "হ্যাঁ পেয়েছি। আরে, কাপড়টা এত ভালো হবে এটা আমি কল্পনাও করিনি" },
    { platform: "Messenger", image: "assets/reviews/chat-4.webp", w: 720, h: 1092,
      text: "আপু ড্রেস পেয়ে গেছি আপু ❤️" }
  ];

  global.MA_CHAT_REVIEWS = REVIEWS; // the /reviews page shows the same chats

  var ICON_MESSENGER =
    '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="currentColor" aria-hidden="true"><path d="M12 2C6.477 2 2 6.145 2 11.243c0 2.906 1.447 5.492 3.708 7.17V22l3.405-1.87c.907.25 1.867.385 2.887.385 5.523 0 10-4.145 10-9.243S17.523 2 12 2zm1.043 12.414-2.564-2.736-5.012 2.736L10.9 8.586l2.628 2.736 4.957-2.736-6.442 6.828z"/></svg>';

  var ICON_WHATSAPP =
    '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="currentColor" aria-hidden="true"><path d="M12.004 2a9.99 9.99 0 0 0-8.595 15.07L2.5 21.5l4.55-1.19A9.99 9.99 0 1 0 12.004 2zm5.35 14.01c-.24.67-1.4 1.31-2.02 1.39-.51.07-1.17.12-1.87-.06-.43-.1-.99-.36-1.72-.7-3.02-1.31-4.98-4.46-5.12-4.7-.14-.24-1.19-1.99-1.19-3.68 0-1.69.88-2.52 1.19-2.89.31-.37.68-.46.93-.46.25 0 .5.01.72.03.22.02.57-.04.88.44.31.48 1.05 1.67 1.15 1.8.1.13.17.3.04.48-.13.18-.21.3-.42.48-.21.18-.43.39-.62.56-.21.19-.43.4-.19.78.24.38 1.1 1.72 2.36 2.97 1.54 1.37 2.84 1.8 3.28 2.13.44.33.85.28 1.17.17.32-.11 2.02-.77 2.3-.9.28-.13.47-.2.54-.31.07-.11.07-.64-.17-1.28z"/></svg>';

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function normalizePath() {
    var p = String((global.location && global.location.pathname) || "/");
    p = p.replace(/\/index\.html$/i, "/");
    p = p.replace(/\.html$/i, "");
    if (p.length > 1 && p.charAt(p.length - 1) === "/") p = p.slice(0, -1);
    return p || "/";
  }

  function shouldShow() {
    return !SKIP_PATH.test(normalizePath());
  }

  function platformIcon(platform) {
    return platform === "WhatsApp" ? ICON_WHATSAPP : ICON_MESSENGER;
  }

  function platformClass(platform) {
    return platform === "WhatsApp" ? "ma-platform-wa" : "ma-platform-msg";
  }

  function reviewCard(r) {
    return (
      '<article class="ma-review-shot-card">' +
      '<button type="button" class="ma-review-shot" aria-haspopup="dialog" aria-label="পুরো রিভিউ দেখুন">' +
      '<img src="/' + esc(r.image) + '" width="' + r.w + '" height="' + r.h + '" alt="ক্রেতার চ্যাট: ' + esc(r.text) + '" loading="lazy" decoding="async" draggable="false"></button>' +
      '<div class="ma-review-shot-body">' +
      '<p class="ma-review-text">“' + esc(r.text) + '”</p>' +
      '<div class="ma-review-foot"><span class="ma-review-platform ' + platformClass(r.platform) + '">' + platformIcon(r.platform) + esc(r.platform) + "</span><span>Customer chat</span></div>" +
      "</div></article>"
    );
  }

  function buildHtml() {
    var cards = REVIEWS.map(reviewCard).join("");
    return (
      '<div class="ma-reviews-wrap">' +
      '<div class="ma-reviews-head">' +
      '<div class="ma-reviews-eyebrow">Customer reviews</div>' +
      '<h2 class="ma-reviews-title" id="ma-reviews-title">What our customers say</h2>' +
      "</div>" +
      '<div class="ma-reviews-track-wrap">' +
      '<div class="ma-reviews-track" id="maReviewsTrack" tabindex="0" aria-label="Client review screenshots">' +
      cards +
      "</div>" +
      '<div class="ma-reviews-nav">' +
      '<button type="button" class="ma-reviews-nav-btn" id="maReviewsPrev" aria-label="Previous review">' +
      "&#8592;</button>" +
      '<button type="button" class="ma-reviews-nav-btn" id="maReviewsNext" aria-label="Next review">' +
      "&#8594;</button>" +
      "</div>" +
      '<div class="ma-reviews-dots" id="maReviewsDots"></div>' +
      "</div>" +
      '<div class="ma-reviews-cta"><a href="/reviews" class="ma-reviews-more">All reviews <span aria-hidden="true">&rarr;</span></a></div>' +
      "</div>"
    );
  }

  /* ---------- full review: opens when a card is pressed ---------- */
  var popup = null, popAt = 0, popBack = null, popChanged = null;
  function closeReview() {
    if (!popup) return;
    popup.remove(); popup = null;
    document.removeEventListener("keydown", popKey, true);
    document.body.style.overflow = "";
    if (popBack && popBack.focus) popBack.focus({ preventScroll: true });
    if (popChanged) popChanged();
  }
  function popKey(ev) {
    if (ev.key === "Escape") { ev.stopPropagation(); closeReview(); }
    else if (ev.key === "ArrowRight") showReview(popAt + 1);
    else if (ev.key === "ArrowLeft") showReview(popAt - 1);
    else if (ev.key === "Tab") {
      var f = popup.querySelectorAll("button, a[href]"), first = f[0], last = f[f.length - 1];
      if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
      else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
    }
  }
  function showReview(i) {
    var n = REVIEWS.length, focus = popup && document.activeElement && document.activeElement.getAttribute("data-pop");
    popAt = ((i % n) + n) % n;
    var r = REVIEWS[popAt];
    if (!popup) {
      popBack = document.activeElement;
      popup = document.createElement("div");
      popup.className = "ma-review-pop";
      popup.setAttribute("role", "dialog"); popup.setAttribute("aria-modal", "true"); popup.setAttribute("aria-label", "ক্রেতার রিভিউ");
      popup.addEventListener("click", function (ev) {
        var b = ev.target.closest("[data-pop]");
        if (ev.target === popup || (b && b.getAttribute("data-pop") === "x")) closeReview();
        else if (b) showReview(popAt + (b.getAttribute("data-pop") === "next" ? 1 : -1));
      });
      document.body.appendChild(popup);
      document.body.style.overflow = "hidden";
      document.addEventListener("keydown", popKey, true);
    }
    popup.innerHTML =
      '<div class="ma-review-pop-card"><div class="ma-review-pop-photo"><span>' + esc(r.platform) + '</span><img src="/' + esc(r.image) + '" width="' + r.w + '" height="' + r.h + '" alt="ক্রেতার চ্যাট: ' + esc(r.text) + '"></div>' +
      '<div class="ma-review-pop-main"><button type="button" class="ma-review-pop-x" data-pop="x" aria-label="বন্ধ করুন">&times;</button>' +
      '<div class="ma-review-pop-who"><span class="ma-review-platform ' + platformClass(r.platform) + '">' + platformIcon(r.platform) + "</span><div><strong>" + esc(r.platform) + " চ্যাট</strong><small>ক্রেতার আসল চ্যাট, নাম গোপন রাখা</small></div></div>" +
      '<p class="ma-review-pop-text">“' + esc(r.text) + '”</p><a class="ma-review-pop-all" href="/reviews">All reviews &rarr;</a>' +
      '<div class="ma-review-pop-nav"><small>REVIEW ' + (popAt + 1) + " OF " + n + '</small><button type="button" data-pop="prev">&lsaquo; Prev</button><button type="button" data-pop="next">Next &rsaquo;</button></div></div></div>';
    (popup.querySelector('[data-pop="' + (focus || "x") + '"]') || popup.querySelector("button")).focus({ preventScroll: true });
    if (popChanged) popChanged();
  }

  // No review/rating structured data here: Google does not accept a store's own reviews about itself
  // on Organization/OnlineStore markup. Real product reviews belong in Product markup on that product's page.

  function initCarousel(track) {
    if (!track) return;
    var cards = track.querySelectorAll(".ma-review-shot-card");
    if (!cards.length) return;

    var dotsWrap = document.getElementById("maReviewsDots");
    var prevBtn = document.getElementById("maReviewsPrev");
    var nextBtn = document.getElementById("maReviewsNext");
    var n = cards.length;
    var index = 0;
    var isHoverPaused = false;
    var isOffscreen = false;
    var isHidden = !!document.hidden;
    var resumeTimer = null;

    var reduceMotion = !!(global.matchMedia && global.matchMedia("(prefers-reduced-motion: reduce)").matches);
    var canAnimate = typeof Element !== "undefined" && typeof Element.prototype.animate === "function";
    // Continuous, seamless auto-running marquee (slow right-to-left drift) driven by a
    // compositor-run CSS transform animation (Web Animations API): sub-pixel smooth, no
    // per-frame JavaScript. Reduced-motion visitors (or very old browsers) keep the calm
    // "one card every few seconds" scroll behaviour.
    var marquee = n >= 2 && !reduceMotion && canAnimate;

    var STEP_MS = 3200;      // step autoplay interval (fallback mode)
    var SPEED = 38;          // marquee drift, px per second
    var RESUME_MS = 2200;    // resume this long after the visitor stops interacting
    var GLIDE_MS = 450;      // arrow / dot glide duration

    var autoplayTimer = null;
    var allCards = Array.prototype.slice.call(cards);
    var rail = null;         // wrapper that gets transformed
    var anim = null;         // the looping animation
    var setW = 0;            // width of one full set of reviews (cards + gaps)
    var duration = 0;        // ms for one loop
    var glideRaf = 0;
    var dragging = false;
    var dotTimer = 0;

    function isPausedNow() {
      return isHoverPaused || !!popup || !!pushDir || isOffscreen || isHidden || dragging || !!glideRaf;
    }

    function wrap(i) {
      return ((i % n) + n) % n;
    }

    /* ---------- marquee ---------- */

    function measureSet() {
      // sub-pixel accurate so the loop seam is invisible
      var first = allCards[0].getBoundingClientRect();
      var last = allCards[n - 1].getBoundingClientRect();
      var gap = n > 1 ? allCards[1].getBoundingClientRect().left - first.right : 0;
      setW = last.right - first.left + gap;
    }

    function removeClones() {
      Array.prototype.forEach.call(track.querySelectorAll('[data-ma-clone="1"]'), function (el) {
        el.parentNode.removeChild(el);
      });
    }

    function buildRail() {
      if (!rail) {
        var cs = global.getComputedStyle(track);
        rail = document.createElement("div");
        rail.className = "ma-reviews-rail";
        rail.style.cssText =
          "display:flex;flex:0 0 auto;gap:" + (cs.columnGap && cs.columnGap !== "normal" ? cs.columnGap : "20px") +
          ";will-change:transform;user-select:none;-webkit-user-select:none";
        allCards.forEach(function (c) { rail.appendChild(c); });
        track.appendChild(rail);
        // the track becomes a clipping window; vertical page scroll still works (touch-action)
        track.style.overflow = "hidden";
        track.style.scrollSnapType = "none";
        track.style.touchAction = "pan-y";
        track.style.cursor = "grab";
      }
      removeClones();
      measureSet();
      if (!(setW > 0)) return false;
      var sets = Math.ceil(track.clientWidth / setW) + 1; // enough copies to fill the window while looping
      for (var s = 1; s <= sets; s++) {
        for (var c = 0; c < n; c++) {
          var clone = allCards[c].cloneNode(true);
          clone.setAttribute("aria-hidden", "true");
          clone.setAttribute("data-ma-clone", "1");
          clone.setAttribute("inert", "");
          rail.appendChild(clone);
        }
      }
      return true;
    }

    function startAnimation(fromFraction) {
      if (anim) anim.cancel();
      duration = (setW / SPEED) * 1000;
      anim = rail.animate(
        [{ transform: "translate3d(0,0,0)" }, { transform: "translate3d(" + -setW + "px,0,0)" }],
        { duration: duration, iterations: Infinity, easing: "linear" }
      );
      anim.currentTime = (fromFraction || 0) * duration + duration; // keep it positive after any rewind
      syncPlayState();
    }

    function fraction() {
      var t = Number(anim.currentTime) || 0;
      return (((t % duration) + duration) % duration) / duration;
    }

    function syncPlayState() {
      if (!anim) return;
      if (isPausedNow()) {
        if (anim.playState === "running") anim.pause();
      } else if (anim.playState !== "running") {
        anim.play();
      }
    }

    // shift the loop position by dx pixels (positive = content moves left)
    function shiftBy(dx) {
      var t = Number(anim.currentTime) || 0;
      var next = t + (dx / SPEED) * 1000;
      while (next < duration) next += duration; // stay in a positive iteration
      anim.currentTime = next;
    }

    function glide(deltaPx) {
      cancelAnimationFrame(glideRaf);
      var start = null;
      var done = 0;
      function tick(ts) {
        if (start === null) start = ts;
        var p = Math.min(1, (ts - start) / GLIDE_MS);
        var eased = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
        shiftBy((deltaPx * eased) - done);
        done = deltaPx * eased;
        if (p < 1) {
          glideRaf = requestAnimationFrame(tick);
        } else {
          glideRaf = 0;
          syncPlayState();
        }
      }
      if (anim && anim.playState === "running") anim.pause();
      glideRaf = requestAnimationFrame(tick);
    }

    // The mouse resting on an arrow keeps the row moving: right arrow = cards go left, left arrow = cards go right.
    var PUSH_SPEED = 210, pushDir = 0, pushRaf = 0;
    function push(dir) {
      cancelAnimationFrame(pushRaf);
      pushDir = marquee && anim ? dir : 0;
      syncPlayState();
      if (!pushDir) return;
      var last = 0, speed = 0;
      pushRaf = requestAnimationFrame(function tick(ts) {
        var dt = last ? Math.min(0.05, (ts - last) / 1000) : 0;
        last = ts;
        speed = Math.min(PUSH_SPEED, speed + PUSH_SPEED * 3 * dt); // eases in
        if (!glideRaf && !popup) shiftBy(pushDir * speed * dt);
        pushRaf = requestAnimationFrame(tick);
      });
    }
    function pushOn(btn, dir) {
      if (!btn) return;
      btn.addEventListener("pointerenter", function (ev) { if (ev.pointerType === "mouse") push(dir); });
      btn.addEventListener("pointerleave", function () { if (pushDir) { push(0); index = nearestIndex(); updateDots(); } });
    }
    pushOn(prevBtn, -1);
    pushOn(nextBtn, 1);

    // Which review is under this point (the repeated copies are inert, so the browser cannot tell).
    function reviewAt(x, y) {
      var all = track.querySelectorAll(".ma-review-shot-card");
      for (var c = 0; c < all.length; c++) {
        var r = all[c].getBoundingClientRect();
        if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return c % n;
      }
      return -1;
    }
    popChanged = syncPlayState;
    track.addEventListener("click", function (ev) {
      if (anim && ev.detail) return; // a real press is handled where the drag ends
      var i = allCards.indexOf(ev.target.closest(".ma-review-shot-card"));
      if (i >= 0) showReview(i);
    });

    function cardCenterOffset(card) {
      var r = card.getBoundingClientRect();
      var t = track.getBoundingClientRect();
      return r.left + r.width / 2 - (t.left + t.width / 2);
    }

    function nearestIndex() {
      var all = track.querySelectorAll(".ma-review-shot-card");
      var best = 0;
      var bestDist = Infinity;
      for (var c = 0; c < all.length; c++) {
        var dist = Math.abs(cardCenterOffset(all[c]));
        if (dist < bestDist) {
          bestDist = dist;
          best = c;
        }
      }
      return wrap(best);
    }

    function cardStep() {
      var a = allCards[0].getBoundingClientRect();
      var gap = n > 1 ? allCards[1].getBoundingClientRect().left - a.right : 0;
      return a.width + gap;
    }

    /* ---------- shared UI ---------- */

    // IMPORTANT: only moves the carousel itself (never scrolls the page).
    function scrollTo(i) {
      i = wrap(i);
      index = i;
      if (marquee && anim) {
        // glide to the copy of card i that is closest to the middle of the window
        var all = track.querySelectorAll(".ma-review-shot-card");
        var bestDelta = Infinity;
        for (var c = i; c < all.length; c += n) {
          var d = cardCenterOffset(all[c]);
          if (Math.abs(d) < Math.abs(bestDelta)) bestDelta = d;
        }
        if (isFinite(bestDelta)) glide(bestDelta);
      } else {
        var card = allCards[i];
        if (card) {
          var left = card.offsetLeft - (track.clientWidth - card.offsetWidth) / 2;
          track.scrollTo({ left: left, behavior: "smooth" });
        }
      }
      updateDots();
    }

    function stepBy(dir) {
      if (marquee && anim) {
        glide(dir * cardStep());
        return;
      }
      scrollTo(index + dir);
    }

    function updateDots() {
      if (!dotsWrap) return;
      var dots = dotsWrap.querySelectorAll(".ma-reviews-dot");
      dots.forEach(function (dot, i) {
        dot.classList.toggle("is-active", i === index);
      });
      // Infinite loop — arrows and autoplay always stay active.
      if (prevBtn) prevBtn.disabled = false;
      if (nextBtn) nextBtn.disabled = false;
    }

    function startStepAutoplay() {
      stopStepAutoplay();
      if (n < 2) return;
      autoplayTimer = setInterval(function () {
        if (isPausedNow()) return;
        scrollTo(index + 1); // right-to-left: next card slides in from the right
      }, STEP_MS);
    }

    function stopStepAutoplay() {
      if (autoplayTimer) {
        clearInterval(autoplayTimer);
        autoplayTimer = null;
      }
    }

    function pauseThenResume() {
      isHoverPaused = true;
      syncPlayState();
      clearTimeout(resumeTimer);
      resumeTimer = setTimeout(function () {
        isHoverPaused = false;
        syncPlayState();
      }, marquee ? RESUME_MS : STEP_MS);
    }

    function hold() {
      clearTimeout(resumeTimer);
      isHoverPaused = true;
      syncPlayState();
    }
    function release() {
      isHoverPaused = false;
      syncPlayState();
    }

    track.addEventListener("mouseenter", hold);
    track.addEventListener("mouseleave", function () { if (!dragging) release(); });
    track.addEventListener("focusin", hold);
    track.addEventListener("focusout", release);
    track.addEventListener("touchstart", hold, { passive: true });
    track.addEventListener("touchend", pauseThenResume, { passive: true });
    track.addEventListener("touchcancel", pauseThenResume, { passive: true });
    document.addEventListener("visibilitychange", function () {
      isHidden = !!document.hidden;
      syncPlayState();
    });

    // Only run while the carousel is actually visible on screen (also stops the old
    // "page jumps down while browsing products" problem).
    if ("IntersectionObserver" in global) {
      var io = new IntersectionObserver(
        function (entries) {
          entries.forEach(function (entry) {
            isOffscreen = !entry.isIntersecting;
          });
          syncPlayState();
        },
        { threshold: 0.2 }
      );
      io.observe(track);
    }

    if (dotsWrap) {
      dotsWrap.innerHTML = "";
      for (var d = 0; d < n; d++) {
        (function (di) {
          var dot = document.createElement("button");
          dot.type = "button";
          dot.className = "ma-reviews-dot" + (di === 0 ? " is-active" : "");
          dot.setAttribute("aria-label", "Review " + (di + 1));
          dot.addEventListener("click", function () {
            scrollTo(di);
            pauseThenResume();
          });
          dotsWrap.appendChild(dot);
        })(d);
      }
    }

    if (prevBtn) {
      prevBtn.addEventListener("click", function () {
        stepBy(-1);
        pauseThenResume();
      });
    }
    if (nextBtn) {
      nextBtn.addEventListener("click", function () {
        stepBy(1);
        pauseThenResume();
      });
    }

    // fallback mode: after native scrolling stops, refresh the active dot
    var scrollTimer;
    track.addEventListener(
      "scroll",
      function () {
        if (marquee) return;
        clearTimeout(scrollTimer);
        scrollTimer = setTimeout(function () {
          index = nearestIndex();
          updateDots();
        }, 120);
      },
      { passive: true }
    );

    updateDots();

    function enableDrag() {
      var startX = 0;
      var startT = 0;
      track.addEventListener("pointerdown", function (ev) {
        if (!anim || (ev.pointerType === "mouse" && ev.button !== 0)) return;
        cancelAnimationFrame(glideRaf);
        glideRaf = 0;
        dragging = true;
        startX = ev.clientX;
        startT = Number(anim.currentTime) || 0;
        clearTimeout(resumeTimer);
        syncPlayState();
        track.style.cursor = "grabbing";
        try { track.setPointerCapture(ev.pointerId); } catch (e) {}
      });
      track.addEventListener("pointermove", function (ev) {
        if (!dragging || !anim) return;
        var next = startT - ((ev.clientX - startX) / SPEED) * 1000;
        while (next < duration) next += duration;
        anim.currentTime = next;
      });
      function endDrag(ev) {
        if (!dragging) return;
        var tapped = ev.type === "pointerup" && Math.abs(ev.clientX - startX) < 6 ? reviewAt(ev.clientX, ev.clientY) : -1;
        dragging = false;
        track.style.cursor = "grab";
        index = nearestIndex();
        updateDots();
        pauseThenResume();
        if (tapped >= 0) showReview(tapped);
      }
      track.addEventListener("pointerup", endDrag);
      track.addEventListener("pointercancel", endDrag);
      // keyboard: the track is focusable (tabindex=0)
      track.addEventListener("keydown", function (ev) {
        if (ev.key === "ArrowRight") { ev.preventDefault(); stepBy(1); pauseThenResume(); }
        else if (ev.key === "ArrowLeft") { ev.preventDefault(); stepBy(-1); pauseThenResume(); }
      });
    }

    // Autoplay is switched on by the caller once the stylesheet has loaded: before that the
    // cards are unstyled, so their widths (needed to build the seamless loop) are meaningless.
    var activated = false;
    function activate(tries) {
      if (activated) return;
      tries = tries || 0;
      if (marquee) {
        measureSet();
        if (!(setW > 0) && tries < 8) {
          setTimeout(function () { activate(tries + 1); }, 400);
          return;
        }
      }
      activated = true;
      if (marquee && buildRail()) {
        startAnimation(0);
        enableDrag();
        dotTimer = setInterval(function () {
          if (isPausedNow() && !dragging) return;
          var i = nearestIndex();
          if (i !== index) {
            index = i;
            updateDots();
          }
        }, 300);
        var resizeTimer;
        var carouselWidth = track.clientWidth;
        function scheduleRailResize() {
          var nextWidth = track.clientWidth;
          if (!nextWidth || nextWidth === carouselWidth) return;
          carouselWidth = nextWidth;
          clearTimeout(resizeTimer);
          resizeTimer = setTimeout(function () {
            var f = anim ? fraction() : 0;
            if (buildRail()) startAnimation(f);
          }, 200);
        }
        // Rebuild cloned cards only when the carousel's width changes, not
        // whenever the mobile address bar changes the viewport height.
        if (typeof global.ResizeObserver === "function") {
          var railObserver = new global.ResizeObserver(scheduleRailResize);
          railObserver.observe(track);
        } else {
          global.addEventListener("resize", scheduleRailResize, { passive: true });
        }
      } else {
        marquee = false;
        startStepAutoplay();
      }
    }
    return activate;
  }

  function ensureCss(onReady) {
    var existing = document.getElementById("ma-reviews-css");
    if (existing) {
      // Stylesheet tag already present; if it has already loaded, run
      // immediately, otherwise wait for its load event too.
      if (existing.getAttribute("data-loaded") === "1") {
        onReady();
      } else {
        existing.addEventListener("load", onReady, { once: true });
        // Safety net in case the load event was missed (e.g. cached
        // instantly) — never block the section forever.
        setTimeout(onReady, 800);
      }
      return;
    }
    var link = document.createElement("link");
    link.id = "ma-reviews-css";
    link.rel = "stylesheet";
    link.href = "/customer-reviews.css?v=c07df07ac0698d9b" + VERSION;
    link.addEventListener(
      "load",
      function () {
        link.setAttribute("data-loaded", "1");
        onReady();
      },
      { once: true }
    );
    // Safety net: never keep the section hidden forever if the
    // stylesheet fails to fire a load event for some reason.
    setTimeout(onReady, 800);
    document.head.appendChild(link);
  }

  function mount() {
    if (global.__maCustomerReviewsMounted || !shouldShow()) return;

    var footerMount = document.getElementById("site-footer-mount");
    if (!footerMount) return;

    var mountEl = document.getElementById("ma-customer-reviews-mount");
    if (!mountEl) {
      mountEl = document.createElement("section");
      mountEl.id = "ma-customer-reviews-mount";
      mountEl.setAttribute("aria-labelledby", "ma-reviews-title");
      footerMount.parentNode.insertBefore(mountEl, document.querySelector(".home-account") || footerMount);
    }

    // Hidden until the stylesheet is confirmed loaded — this is what
    // prevents the "huge unstyled icon" flash some people saw on a
    // hard refresh, when the markup could paint before its CSS did.
    mountEl.style.visibility = "hidden";

    mountEl.innerHTML = buildHtml();
    var activateCarousel = initCarousel(document.getElementById("maReviewsTrack"));
    global.__maCustomerReviewsMounted = true;

    ensureCss(function () {
      mountEl.style.visibility = "";
      if (typeof activateCarousel === "function") activateCarousel();
    });
  }

  global.MaCustomerReviews = { mount: mount };
})(typeof window !== "undefined" ? window : this);
