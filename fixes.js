// ShabadArth - fixes.js
// Add ONE line inside <head> of index.html:   <script src="/fixes.js"></script>
(function () {
  'use strict';

  // M5: visitors cannot start the self-test from the address bar
  if (/[?&]qa=1/.test(location.search)) history.replaceState(null, '', location.pathname);

  const css = `
  /* M9: readable contrast */
  .text-saffron, .hover\\:text-saffron:hover, .group:hover .group-hover\\:text-saffron { color: #A34A08 !important; }
  .bg-saffron { background-color: #A34A08 !important; }
  .bg-navy .text-saffron, .bg-navy .hover\\:text-saffron:hover { color: #F2B35E !important; }
  [class*="text-navy/4"], [class*="text-navy/5"], [class*="text-navy/6"], [class*="text-navy/7"] { color: rgba(28,46,74,.82) !important; }
  #shabadInput::placeholder { color: rgba(28,46,74,.75) !important; opacity: 1; }
  button:focus-visible, textarea:focus-visible, a:focus-visible { outline: 3px solid #A34A08; outline-offset: 2px; }
  /* H6: header fits small phones */
  @media (max-width: 480px) {
    header > div { padding-left: 12px !important; padding-right: 12px !important; gap: 8px !important; }
    header h1 { font-size: 1.05rem !important; }
    header h1 + p { display: none !important; }
    header h1 [lang="hi"] { display: none !important; }
    header .gap-3 { gap: 8px !important; min-width: 0; }
  }`;

  const BUSY = {
    English: 'The service is busy right now. Please try again in a minute.',
    Hinglish: 'Bahut Sangat is waqt jud rahi hai. Kripya ek minute baad dobara koshish karein.',
    Hindi: 'इस समय सेवा व्यस्त है। कृपया एक मिनट बाद फिर कोशिश करें।',
    Punjabi: 'ਇਸ ਵੇਲੇ ਸੇਵਾ ਰੁੱਝੀ ਹੋਈ ਹੈ। ਕਿਰਪਾ ਕਰਕੇ ਇੱਕ ਮਿੰਟ ਬਾਅਦ ਦੁਬਾਰਾ ਕੋਸ਼ਿਸ਼ ਕਰੋ।'
  };
  const SITE = 'https://shabadarth.vercel.app/';
  const idOf = d => ((d && d.source || '').match(/#(\d+(?:\.\d+)?)/) || [])[1] || '';
  const isShabad = d => !!(d && d.verses && d.verses.length);

  function start() {
    const style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);

    // ---- One search at a time; clear message for every failure (H1, H4, M1, M6)
    let ticket = 0;
    let running = null;
    window.analyzeShabad = async function (forced = null, forceDetailed = false) {
      hideStatus();
      stopSpeech();
      const text = String(forced !== null ? forced : shabadInput.value).trim().slice(0, 600);
      if (!text) {
        showStatus('Please paste a Shabad, Gurmukhi/transliterated line, or a keyword to search.');
        shabadInput.focus();
        return;
      }
      const mine = ++ticket;
      const lang = selectedLanguage;
      if (running) running.abort();
      const ctrl = running = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 58000);
      disambiguationSection.classList.add('hidden');
      resultsSection.classList.add('hidden');
      setLoading(true, 'Searching...');
      try {
        const r = await fetch('/api/reflect', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ queryText: text, selectedLanguage: lang }),
          signal: ctrl.signal
        });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const data = await r.json();
        if (mine !== ticket) return;
        if (data.needsDisambiguation && Array.isArray(data.disambiguation) && data.disambiguation.length) {
          renderDisambiguation(data.disambiguation);
          disambiguationSection.classList.remove('hidden');
          disambiguationSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } else if (data.reflection) {
          currentReflection = {
            id: Date.now().toString(), isDemo: false, language: lang,
            savedAt: new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }),
            ...data.reflection
          };
          renderReflection(currentReflection);
          resultsSection.classList.remove('hidden');
          resultsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
          saveBtnLabel.textContent = 'Save to Reflections';
        } else {
          throw new Error('Empty reply');
        }
      } catch (e) {
        if (mine === ticket) showStatus(BUSY[lang] || BUSY.Hinglish);
      } finally {
        clearTimeout(timer);
        if (mine === ticket) setLoading(false);
      }
    };

    // ---- Never guess a source; flag old saved results (H3)
    const drawReflection = window.renderReflection;
    window.renderReflection = function (d) {
      drawReflection({ ...d, source: d.source || 'Source not verified' });
      // Point to the line the person searched for, because a Shabad often starts elsewhere
      (d.verses || []).forEach((v, i) => {
        const row = v.isAsked && resVersesContainer.children[i];
        if (!row) return;
        const tag = document.createElement('span');
        tag.textContent = 'You searched for this line';
        tag.style.cssText = 'display:inline-block;padding:2px 8px;border-radius:999px;background:#1C2E4A;color:#FAF6F0;font-size:12px;font-weight:600';
        row.firstElementChild.appendChild(tag);
      });
      const old = isShabad(d) && !idOf(d);
      let warn = document.getElementById('oldResultWarning');
      if (!warn) {
        warn = document.createElement('p');
        warn.id = 'oldResultWarning';
        warn.setAttribute('role', 'alert');
        warn.style.cssText = 'margin:12px 16px;padding:12px;border:2px solid #A34A08;border-radius:12px;background:#FAF6F0;color:#1C2E4A;font-size:14px;font-weight:600';
        warn.textContent = 'This was saved before Gurbani text was verified and may contain wrong lines. Please search for the Shabad again and delete this copy.';
        resVersesContainer.parentElement.insertBefore(warn, resVersesContainer);
      }
      warn.hidden = !old;
      const useful = isShabad(d) && !old;
      for (const b of [shareWhatsappBtn, copyReflectionBtn, saveJournalBtn]) b.style.display = useful ? '' : 'none';
    };

    // ---- WhatsApp: whole lines, source, AI note, and a link to the same Shabad (H5)
    shareWhatsappBtn.addEventListener('click', e => {
      e.stopImmediatePropagation();
      const d = currentReflection;
      if (!isShabad(d) || !idOf(d)) return;
      const key = d.verses.filter(v => v.isRahao);
      const lines = (key.length ? key : d.verses.filter(v => v.literalArth).slice(0, 2)).slice(0, 4);
      const saransh = String(d.coreMessage || '').split('\n\n')[0];
      const short = saransh.length > 500 ? saransh.slice(0, 500).replace(/\s+\S*$/, '') + '…' : saransh;
      const msg = [
        `*${d.title}*`, d.source.replace(/ · #[\d.]+$/, ''),
        lines.map(v => `*${v.originalLine}*\n${v.literalArth}`).join('\n\n'),
        short,
        '_Gurbani text: BaniDB. Meaning is AI-assisted; please verify with a trusted scholar._',
        `Full Shabad: ${SITE}?s=${idOf(d)}&l=${encodeURIComponent(d.language || selectedLanguage)}&t=${encodeURIComponent(d.title)}`
      ].join('\n\n');
      window.open('https://api.whatsapp.com/send?text=' + encodeURIComponent(msg), '_blank', 'noopener,noreferrer');
      showToast('Opening WhatsApp');
    }, true);

    // ---- Listen reads the summary only, so say so (M3)
    const oldStop = window.stopSpeech;
    window.stopSpeech = function () { oldStop(); listenBtnLabel.textContent = 'Listen to summary'; };
    listenBtnLabel.textContent = 'Listen to summary';

    // ---- Honest wording (M2, M8)
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const swaps = [
      [/Detailed Gurbani Meanings & Real-Life Reflections/, 'Detailed Gurbani Meanings'],
      [/line-by-line meaning and practical real-life reflections/, 'line-by-line meaning'],
      [/line-by-line meanings, and real-life notes/, 'and line-by-line meanings']
    ];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (/SCRIPT|STYLE/.test(n.parentElement.tagName)) continue;
      for (const [a, b] of swaps) if (a.test(n.data)) n.data = n.data.replace(a, b);
    }
    document.title = 'ShabadArth — Detailed Gurbani Meanings';
    const privacy = document.createElement('p');
    privacy.style.cssText = 'font-size:12px;margin-top:8px;color:#1C2E4A';
    privacy.textContent = 'What you search is sent to BaniDB to find the Shabad, and may be sent to Google Gemini to write the meaning. Please do not enter personal details.';
    shabadInput.insertAdjacentElement('afterend', privacy);

    // ---- The text sent must match the button that was tapped
    SAMPLE_SHABADS.parhar = 'Dukh Parhar Sukh Ghar Lai Jaye #5';

    // ---- Input limit (M7)
    shabadInput.maxLength = 600;

    // ---- Screen readers and keyboard (M10)
    for (const el of [statusBanner, toastEl]) { el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite'); }
    const markLang = () => langButtons.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.lang === selectedLanguage)));
    const oldLang = window.setLanguageUI;
    window.setLanguageUI = function (l) { oldLang(l); markLang(); };
    markLang();
    journalDrawer.setAttribute('role', 'dialog');
    journalDrawer.setAttribute('aria-modal', 'true');
    journalDrawer.setAttribute('aria-label', 'Saved Reflections');
    closeJournalBtn.setAttribute('aria-label', 'Close Saved Reflections');
    journalDrawer.inert = true;
    const isOpen = () => !journalDrawer.classList.contains('translate-x-full');
    new MutationObserver(() => {
      if (isOpen() && journalDrawer.inert) { journalDrawer.inert = false; closeJournalBtn.focus(); }
      else if (!isOpen() && !journalDrawer.inert) { journalDrawer.inert = true; openJournalBtn.focus(); }
    }).observe(journalDrawer, { attributes: true, attributeFilter: ['class'] });
    document.addEventListener('keydown', e => {
      if (!isOpen()) return;
      if (e.key === 'Escape') closeJournalDrawer();
      if (e.key === 'Tab') {
        const f = [...journalDrawer.querySelectorAll('button')].filter(b => b.offsetParent);
        const edge = e.shiftKey ? f[0] : f[f.length - 1];
        if (document.activeElement === edge) { e.preventDefault(); (e.shiftKey ? f[f.length - 1] : f[0]).focus(); }
      }
    });

    // ---- Easier to read (found by going through the app as a visitor)
    const showId = t => t.replace(/ · #[\d.]+$/, '');
    const box = resVersesContainer.parentElement;
    const samples = {
      dukh: 'Dukh Bhanjan Tera Naam', vaid: 'Mera Baid Guru Govinda'
    };
    for (const k in samples) {
      const b = document.querySelector(`.sample-btn[data-sample="${k}"]`);
      if (b) b.textContent = samples[k];
    }
    const extra = document.createElement('style');
    extra.textContent = '#resultsSection,#disambiguationSection{scroll-margin-top:96px}' +
      '#resVersesContainer>div{scroll-margin-top:96px}' +
      '#resCoreMessage a{color:#A34A08;text-decoration:underline;font-weight:700}';
    document.head.appendChild(extra);

    // The label above the summary, and the small label above the heading
    const leaf = re => [...resultsSection.querySelectorAll('*')].find(e => !e.children.length && re.test(e.textContent.trim()));
    const summaryLabel = leaf(/^Overall Meaning/i);
    const refLabel = leaf(/^Shabad Reference$/i);
    const mainLabel = [...resultsSection.querySelectorAll('h3')].find(e => /Detailed Shabad Reflection/.test(e.textContent));

    const goTo = document.createElement('button');
    goTo.type = 'button';
    goTo.textContent = 'Go to your line ↓';
    goTo.style.cssText = 'margin-top:12px;padding:8px 14px;border-radius:10px;border:1px solid #FAF6F0;background:transparent;color:#FAF6F0;font-size:14px;font-weight:600;cursor:pointer';
    resSource.insertAdjacentElement('afterend', goTo);

    const draw2 = window.renderReflection;
    window.renderReflection = function (d) {
      draw2(d);
      const shabad = isShabad(d);
      resSource.textContent = showId(resSource.textContent);
      box.style.display = shabad ? '' : 'none';
      listenBtn.style.display = shabad ? '' : 'none';
      for (const e of [summaryLabel, refLabel, mainLabel]) if (e) e.style.display = shabad ? '' : 'none';

      // Headings such as "Sorath mahalaa 5" are not panktis: no number, no "deep meaning"
      let n = 0;
      let mine = null;
      (d.verses || []).forEach((v, i) => {
        const row = resVersesContainer.children[i];
        const label = row.querySelector('span');
        const line = row.children[1];
        line.textContent = line.textContent.replace(/ (॥)/g, '\u00a0$1');
        if (v.isAsked) mine = row;
        if (v.literalArth === '' && idOf(d)) {
          label.textContent = 'Heading';
          row.lastElementChild.textContent = v.detailedMeaning.replace(/^[^:：]{3,12}:\s*/, '');
          row.lastElementChild.style.fontSize = '13px';
        } else {
          label.textContent = `Pankti ${++n}`;
        }
      });
      goTo.style.display = mine && n > 3 ? '' : 'none';
      goTo.onclick = () => mine.scrollIntoView({ behavior: 'smooth', block: 'start' });

      // Phone numbers and the help site can be tapped
      if (!shabad) {
        const text = resCoreMessage.textContent;
        resCoreMessage.textContent = '';
        text.split(/(0919-057-1553|\b1553\b|\b14416\b|findahelpline\.com)/).forEach(part => {
          if (/^(0919-057-1553|1553|14416|findahelpline\.com)$/.test(part)) {
            const a = document.createElement('a');
            a.textContent = part;
            a.href = part.includes('.com') ? 'https://findahelpline.com' : 'tel:' + part.replace(/-/g, '');
            resCoreMessage.appendChild(a);
          } else resCoreMessage.appendChild(document.createTextNode(part));
        });
      }
    };

    const choices2 = window.renderDisambiguation;
    window.renderDisambiguation = function (list) {
      choices2(list);
      [...disambiguationList.children].forEach(b => {
        const [source, summary] = b.querySelectorAll('p');
        source.textContent = showId(source.textContent);
        summary.style.whiteSpace = 'pre-line';
        summary.textContent = summary.textContent.replace(/॥\s+(?=[A-Za-z])/, '॥\n');
      });
    };

    // No codes in the search box, and results open just below the header
    const search2 = window.analyzeShabad;
    window.analyzeShabad = async function (...args) {
      const run = search2(...args);
      shabadInput.value = shabadInput.value.replace(/\s*#[\d.]+\s*$/, '');
      await run;
      const target = [resultsSection, disambiguationSection].find(e => !e.classList.contains('hidden'));
      if (target) {
        window.scrollTo({ top: target.getBoundingClientRect().top + window.scrollY - 96, behavior: 'instant' });
      }
    };

    // ---- Open a shared Shabad directly: /?s=129&l=English
    const p = new URLSearchParams(location.search);
    if (/^\d+(\.\d+)?$/.test(p.get('s') || '')) {
      if (['English', 'Hindi', 'Punjabi', 'Hinglish'].includes(p.get('l'))) window.setLanguageUI(p.get('l'));
      window.analyzeShabad(`${(p.get('t') || '').replace(/[^A-Za-z ]/g, '').slice(0, 120)} #${p.get('s')}`.trim(), true);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
