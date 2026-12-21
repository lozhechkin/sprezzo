(() => {
  // 0) Interactive Before / After scenario switcher (Office Day 1 · Weekend Day 10 · Dinner Day 24)
  const exampleTabs = Array.from(document.querySelectorAll('[data-example-tab]'));
  const examplePanels = Array.from(document.querySelectorAll('[data-example-panel]'));
  if (exampleTabs.length > 0) {
    exampleTabs.forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetId = btn.getAttribute('data-example-tab');
        exampleTabs.forEach((t) => t.setAttribute('aria-selected', t === btn ? 'true' : 'false'));
        examplePanels.forEach((panel) => {
          panel.hidden = panel.getAttribute('data-example-panel') !== targetId;
        });
      });
    });
  }

  // 0b) Interactive "Apply Sprezzo's tip" highlight toggle inside each Before / After panel
  examplePanels.forEach((panel) => {
    const toggleBtn = panel.querySelector('[data-ba-toggle]');
    const beforeShot = panel.querySelector('[data-ba-pick="before"]');
    const afterShot = panel.querySelector('[data-ba-pick="after"]');
    if (!toggleBtn) return;

    const labelApply = toggleBtn.getAttribute('data-label-apply') || "Apply Sprezzo's tip";
    const labelReset = toggleBtn.getAttribute('data-label-reset') || 'Compare with original';

    const setApplied = (applied) => {
      panel.setAttribute('data-ba-state', applied ? 'after' : 'compare');
      toggleBtn.setAttribute('aria-pressed', applied ? 'true' : 'false');
      toggleBtn.textContent = applied ? labelReset : labelApply;
    };

    toggleBtn.addEventListener('click', () => {
      setApplied(panel.getAttribute('data-ba-state') !== 'after');
    });
    if (afterShot) afterShot.addEventListener('click', () => setApplied(true));
    if (beforeShot) beforeShot.addEventListener('click', () => setApplied(false));
  });

  // 0c) Interactive 1-tap closet confirmation chips inside the Before / After panels
  const closetChips = Array.from(document.querySelectorAll('[data-closet-chip]'));
  closetChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      const next = chip.getAttribute('aria-pressed') !== 'true';
      chip.setAttribute('aria-pressed', next ? 'true' : 'false');
      const mark = chip.querySelector('.tg-btn-mark');
      if (mark) mark.textContent = next ? '✓' : '+';
    });
  });

  // 1) Interactive demo chapter tabs — seek cleanly inside non-overlapping WebVTT window
  const chapterTabs = Array.from(document.querySelectorAll('[data-scene-tab]'));
  const chapterPanels = Array.from(document.querySelectorAll('[data-scene-panel]'));
  const videoEl = document.querySelector('[data-video-slot] video');

  const activateChapter = (targetId) => {
    chapterTabs.forEach((t) => {
      t.setAttribute('aria-selected', t.getAttribute('data-scene-tab') === targetId ? 'true' : 'false');
    });
    chapterPanels.forEach((panel) => {
      panel.hidden = panel.getAttribute('data-scene-panel') !== targetId;
    });
  };

  if (chapterTabs.length > 0) {
    chapterTabs.forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetId = btn.getAttribute('data-scene-tab');
        if (targetId) activateChapter(targetId);

        const seekAttr = btn.getAttribute('data-chapter-seek');
        const seekSec = seekAttr !== null ? Number(seekAttr) : NaN;
        if (videoEl && Number.isFinite(seekSec)) {
          try {
            // Land 0.25s inside the target scene so two adjacent WebVTT cues never overlap on seek
            videoEl.currentTime = seekSec + 0.25;
            if (videoEl.paused) {
              const playPromise = videoEl.play();
              if (playPromise && typeof playPromise.catch === 'function') {
                playPromise.catch(() => {});
              }
            }
          } catch {
            // Ignore seek errors before metadata is available
          }
        }
      });
    });

    if (videoEl) {
      const chapterBounds = chapterTabs
        .map((btn) => ({
          id: btn.getAttribute('data-scene-tab') || '',
          start: Number(btn.getAttribute('data-chapter-seek') || '0'),
        }))
        .sort((a, b) => a.start - b.start);

      videoEl.addEventListener('timeupdate', () => {
        const t = videoEl.currentTime;
        let current = chapterBounds[0]?.id || '';
        for (let i = 0; i < chapterBounds.length; i += 1) {
          if (t >= chapterBounds[i].start) current = chapterBounds[i].id;
        }
        if (current) activateChapter(current);
      });
    }
  }

  // 1b) Captions ON/OFF toggle button synced with native <video> textTracks
  const captionBtn = document.querySelector('[data-caption-toggle]');
  if (captionBtn && videoEl) {
    const labelOn = captionBtn.getAttribute('data-label-on') || 'Captions: ON';
    const labelOff = captionBtn.getAttribute('data-label-off') || 'Captions: OFF';
    const trackEls = Array.from(videoEl.querySelectorAll('track'));
    let userChoice = null;

    const updateBtn = (showing) => {
      captionBtn.setAttribute('aria-pressed', showing ? 'true' : 'false');
      captionBtn.textContent = showing ? labelOn : labelOff;
    };

    const syncCaptionBtn = () => {
      const tracks = videoEl.textTracks;
      let showing = false;
      for (let i = 0; i < tracks.length; i += 1) {
        if (tracks[i].mode === 'showing') showing = true;
      }
      updateBtn(showing);
    };

    const setCaptions = (enable) => {
      userChoice = enable;
      trackEls.forEach((el) => {
        if (enable) el.setAttribute('default', '');
        else el.removeAttribute('default');
      });
      const tracks = videoEl.textTracks;
      for (let i = 0; i < tracks.length; i += 1) {
        tracks[i].mode = enable ? 'showing' : 'hidden';
      }
      updateBtn(enable);
    };

    captionBtn.addEventListener('click', () => {
      const currentlyOn = captionBtn.getAttribute('aria-pressed') === 'true';
      setCaptions(!currentlyOn);
    });

    videoEl.addEventListener('loadedmetadata', () => {
      if (userChoice !== null) setCaptions(userChoice);
      else syncCaptionBtn();
    });
    if (videoEl.textTracks && typeof videoEl.textTracks.addEventListener === 'function') {
      videoEl.textTracks.addEventListener('change', syncCaptionBtn);
    }
    if (videoEl.readyState >= 1) syncCaptionBtn();
  }

  // 2) Waitlist form progressive-enhancement submission to isolated /api/waitlist
  const form = document.querySelector('[data-waitlist-form]');
  if (!form) return;

  const statusEl = form.querySelector('[data-waitlist-status]');
  const submitBtn = form.querySelector('button[type="submit"]');

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (!statusEl || !submitBtn) return;

    const emailInput = form.querySelector('input[name="email"]');
    const noteInput = form.querySelector('input[name="referralSource"]');
    const hpInput = form.querySelector('input[name="website"]');
    const locale = form.getAttribute('data-locale') || 'en';
    const email = emailInput ? emailInput.value.trim() : '';

    if (!email || !email.includes('@')) {
      statusEl.textContent = form.getAttribute('data-msg-invalid') || 'Please enter a valid email.';
      statusEl.className = 'form-status err';
      return;
    }

    submitBtn.disabled = true;
    statusEl.textContent = form.getAttribute('data-msg-sending') || 'Submitting...';
    statusEl.className = 'form-status';

    try {
      const res = await fetch('/api/waitlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          locale,
          referralSource: noteInput ? noteInput.value.trim() : '',
          website: hpInput ? hpInput.value.trim() : '',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        statusEl.textContent =
          data.status === 'already_joined'
            ? form.getAttribute('data-msg-duplicate') || 'Already on the waitlist.'
            : form.getAttribute('data-msg-success') || 'You are on the early-access list.';
        statusEl.className = 'form-status ok';
        if (emailInput) emailInput.value = '';
        if (noteInput) noteInput.value = '';
      } else if (res.status === 429) {
        statusEl.textContent = form.getAttribute('data-msg-ratelimit') || 'Too many requests. Please try again later.';
        statusEl.className = 'form-status err';
      } else {
        statusEl.textContent = form.getAttribute('data-msg-error') || 'Could not save your request right now.';
        statusEl.className = 'form-status err';
      }
    } catch {
      statusEl.textContent = form.getAttribute('data-msg-error') || 'Network error. Please try again.';
      statusEl.className = 'form-status err';
    } finally {
      submitBtn.disabled = false;
    }
  });
})();
