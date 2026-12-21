(() => {
  // 1) Interactive storyboard scene tabs (zero inline JS; strict CSP compliant)
  const sceneTabs = Array.from(document.querySelectorAll('[data-scene-tab]'));
  const scenePanels = Array.from(document.querySelectorAll('[data-scene-panel]'));
  if (sceneTabs.length > 0) {
    sceneTabs.forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetId = btn.getAttribute('data-scene-tab');
        sceneTabs.forEach((t) => t.setAttribute('aria-selected', t === btn ? 'true' : 'false'));
        scenePanels.forEach((panel) => {
          const active = panel.getAttribute('data-scene-panel') === targetId;
          panel.hidden = !active;
        });
      });
    });
  }

  // 1b) Captions ON/OFF toggle button synced with native <video> textTracks
  const captionBtn = document.querySelector('[data-caption-toggle]');
  const videoEl = document.querySelector('[data-video-slot] video');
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
            : form.getAttribute('data-msg-success') || 'You are on the private preview waitlist.';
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
