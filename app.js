(() => {
  'use strict';

  const DATA = window.SITE_DATA;
  if (!DATA) return;

  const ARABIC_OPTS = ['أ', 'ب', 'جـ', 'د', 'هـ'];
  const IMG_BASE = './images/';

  const storage = {
    get(key, fallback) {
      try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
      } catch {
        return fallback;
      }
    },
    set(key, val) {
      try {
        localStorage.setItem(key, JSON.stringify(val));
      } catch {
        // Ignore storage errors (private mode / quota)
      }
    },
    getStr(key) {
      try {
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    setStr(key, val) {
      try {
        localStorage.setItem(key, val);
      } catch {
        // Ignore
      }
    }
  };

  let currentFilter = 'all';
  let currentSection = 'subjects';
  let selectedId = DATA.subjects[0].id;
  let activeTab = 'exam';
  let flashcardIndex = 0;
  let flashcardRevealed = false;
  let quizAnswers = storage.get('sec1_quiz', {});
  let masteredTraps = storage.get('sec1_traps', {});
  let resetArmed = false;
  let resetTimer = null;

  const themeBtn = document.getElementById('themeBtn');
  function applyTheme(mode) {
    const isDark = mode === 'dark';
    document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
    themeBtn.textContent = isDark ? 'الوضع الفاتح' : 'الوضع الداكن';
    themeBtn.setAttribute('aria-pressed', String(isDark));
  }
  applyTheme(storage.getStr('sec1_theme') === 'dark' ? 'dark' : 'light');

  themeBtn.addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    storage.setStr('sec1_theme', next);
  });

  document.getElementById('printBtn').addEventListener('click', () => window.print());

  function esc(t) {
    return String(t).replace(/[&<>"']/g, c => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[c]));
  }

  function imgUrl(filename) {
    return IMG_BASE + encodeURIComponent(filename);
  }

  function showSection(name, updateHash = true) {
    currentSection = name;
    ['subjects', 'overview', 'gallery', 'flashcards'].forEach(k => {
      document.getElementById('view-' + k).style.display = (k === name) ? 'block' : 'none';
      const navBtn = document.getElementById('nav-' + k);
      if (navBtn) navBtn.classList.toggle('active-nav', k === name);
    });
    if (name === 'gallery') renderGallery();
    if (name === 'overview') renderOverview();
    if (name === 'flashcards') renderFlashcards();
    if (updateHash) {
      const targetHash = name === 'subjects' ? `#${selectedId}` : `#${name}`;
      if (location.hash !== targetHash) history.replaceState(null, '', targetHash);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderProgress() {
    const totalTraps = DATA.subjects.reduce((acc, s) => acc + s.traps.length, 0);
    const doneTraps = Object.keys(masteredTraps).filter(k => masteredTraps[k]).length;
    const pct = totalTraps ? Math.round((doneTraps / totalTraps) * 100) : 0;
    document.getElementById('progText').textContent = `${doneTraps} / ${totalTraps}`;
    document.getElementById('progFill').style.width = `${pct}%`;
    document.getElementById('progBarRole').setAttribute('aria-valuenow', String(pct));

    let totalQ = 0;
    let correctQ = 0;
    DATA.subjects.forEach(s => {
      s.questions.forEach((q, qi) => {
        if (q.options) {
          totalQ++;
          const k = s.id + '_' + qi;
          if (quizAnswers[k] === q.ans) correctQ++;
        }
      });
    });
    document.getElementById('scoreText').textContent = `${correctQ} / ${totalQ}`;
  }

  function renderCards() {
    const q = document.getElementById('searchInput').value.trim().toLowerCase();
    const grid = document.getElementById('subjectsGrid');
    const filtered = DATA.subjects.filter(s => {
      if (currentFilter !== 'all' && s.category !== currentFilter) return false;
      if (!q) return true;
      return JSON.stringify(s).toLowerCase().includes(q);
    });

    if (!filtered.length) {
      grid.innerHTML = `<div class="empty-state">مفيش نتائج مطابقة لكلمة البحث. جرّب كلمة تانية.</div>`;
      return;
    }

    grid.innerHTML = filtered.map(s => {
      const catTxt = s.category === 'graded' ? 'مضافة للمجموع' : 'غير مضافة';
      const sel = s.id === selectedId ? 'selected' : '';
      const mcqCount = s.questions.filter(x => x.options).length;
      const essayCount = s.questions.length - mcqCount;
      return `
        <button type="button" class="sub-card ${sel}" data-subject="${esc(s.id)}" aria-pressed="${s.id === selectedId}">
          <div class="sub-top">
            <div class="sub-code" style="background:${esc(s.color)}">${esc(s.code)}</div>
            <span class="sub-badge ${esc(s.category)}">${catTxt}</span>
          </div>
          <h3>${esc(s.title)}</h3>
          <p>${esc(s.subtitle)}</p>
          <div class="sub-foot">
            <span>${s.traps.length} لخبطة</span>
            <span>${mcqCount} كويز · ${essayCount} مقالي</span>
          </div>
        </button>`;
    }).join('');
  }

  function selectSubject(id, scroll = true) {
    if (!DATA.subjects.some(s => s.id === id)) return;
    selectedId = id;
    if (currentSection !== 'subjects') showSection('subjects', false);
    renderCards();
    renderDetail();
    history.replaceState(null, '', `#${id}`);
    if (scroll) {
      document.getElementById('detailMount').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function renderDetail() {
    const s = DATA.subjects.find(x => x.id === selectedId) || DATA.subjects[0];
    const spec = s.exam_spec;
    let body = '';

    if (activeTab === 'exam') {
      body = `
        <div class="bp-grid">
          <div class="bp-card"><small>الدرجة / الحالة</small><strong>${esc(spec.paper_marks)}</strong></div>
          <div class="bp-card"><small>زمن الامتحان</small><strong>${esc(spec.duration)}</strong></div>
          <div class="bp-card"><small>الأسئلة الموضوعية</small><strong>${esc(spec.mcq)}</strong></div>
          <div class="bp-card"><small>الأسئلة المقالية</small><strong>${esc(spec.essay)}</strong></div>
        </div>
        <div class="split-wrap">
          <div class="split-labels">
            <span style="color:var(--primary)">نظام 2026/2027: موضوعي (اختر)</span>
            <span style="color:var(--accent)">مقالي (خطوات / تحليل)</span>
          </div>
          <div class="split-bar" aria-hidden="true"><div class="split-mcq"></div><div class="split-essay"></div></div>
        </div>
        <div class="exp-box neutral" style="border-right-color:${esc(s.color)};">
          <strong>إزاي الامتحان هيجي في المادة دي؟</strong><br />${esc(spec.how_it_comes)}
        </div>`;
    } else if (activeTab === 'summary') {
      body = s.sections.map(sec => `
        <div class="sec-card">
          <h3>${esc(sec.heading)}</h3>
          <div class="lesson-grid">
            ${sec.items.map(([h, b]) => `<div class="lesson-item"><h4>${esc(h)}</h4><p>${esc(b)}</p></div>`).join('')}
          </div>
        </div>`).join('');
    } else if (activeTab === 'traps') {
      body = s.traps.map(([h, b], i) => {
        const k = s.id + '_t' + i;
        const done = !!masteredTraps[k];
        return `
          <div class="trap-card ${done ? 'done' : ''}">
            <div><strong>${done ? '✓ ' : '⚠ '}${esc(h)}</strong><p>${esc(b)}</p></div>
            <button type="button" class="btn" data-trap="${esc(k)}">${done ? 'مُتقَنة ✓' : 'فهمتها'}</button>
          </div>`;
      }).join('');
    } else if (activeTab === 'quiz') {
      let mcqIdx = 0;
      let essayIdx = 0;
      const mcqTotal = s.questions.filter(x => x.options).length;
      const essayTotal = s.questions.length - mcqTotal;
      body = s.questions.map((q, qi) => {
        const k = s.id + '_' + qi;
        if (q.options) {
          mcqIdx++;
          const chosen = quizAnswers[k];
          const opts = q.options.map((o, oi) => {
            let cls = '';
            if (chosen !== undefined) {
              if (oi === q.ans) cls = 'correct';
              else if (oi === chosen) cls = 'wrong';
            }
            return `<button type="button" class="opt-btn ${cls}" data-quiz="${esc(k)}" data-opt="${oi}">${ARABIC_OPTS[oi]}) ${esc(o)}</button>`;
          }).join('');
          const fb = chosen !== undefined
            ? `<div class="exp-box"><strong>${chosen === q.ans ? 'إجابة صحيحة! أحسنت 👏' : 'حاول تنتبه المرة الجاية:'}</strong> ${esc(q.exp)}</div>`
            : '';
          return `<div class="quiz-card"><span class="q-type">${esc(q.type)} · <span class="ltr-num">${mcqIdx} / ${mcqTotal}</span></span><div class="q-title">${esc(q.q)}</div><div class="opts-grid">${opts}</div>${fb}</div>`;
        }
        essayIdx++;
        return `<div class="quiz-card"><span class="q-type">${esc(q.type)} · <span class="ltr-num">${essayIdx} / ${essayTotal}</span></span><div class="q-title">${esc(q.q)}</div><details><summary class="btn" style="display:inline-flex; margin-top:4px;">عرض نموذج الإجابة</summary><div class="exp-box">${esc(q.answer)}</div></details></div>`;
      }).join('');
    } else if (activeTab === 'poster') {
      const src = imgUrl(s.filename);
      const label = `${s.code} · ${s.title}`;
      body = `
        <div class="poster-preview">
          <p class="poster-hint">اضغط على الصورة للتكبير الكامل أو اضغط زر التحميل لحفظها.</p>
          <img src="${src}" alt="بوستر ملخص ${esc(s.title)}" loading="lazy" decoding="async" data-lightbox="${esc(src)}" data-title="${esc(label)}" data-file="${esc(s.filename)}" />
          <div class="poster-actions">
            <button type="button" class="btn" data-lightbox="${esc(src)}" data-title="${esc(label)}" data-file="${esc(s.filename)}">تكبير الصورة ↗</button>
            <a class="btn btn-primary" href="${src}" download="${esc(s.filename)}">تحميل صورة الملخص</a>
          </div>
        </div>`;
    }

    document.getElementById('detailMount').innerHTML = `
      <article class="detail-panel">
        <div class="detail-head" style="background:${esc(s.color)}">
          <div>
            <div class="detail-head-meta">${esc(s.badge)} · صورة رقم ${esc(s.code)}</div>
            <h2>${esc(s.title)}</h2>
            <p>${esc(s.subtitle)}</p>
          </div>
        </div>
        <div class="tab-bar" role="tablist" aria-label="أقسام المادة">
          <button type="button" role="tab" aria-selected="${activeTab === 'exam'}" class="tab-btn ${activeTab === 'exam' ? 'active' : ''}" data-tab="exam">📋 هيجي الامتحان إزاي؟</button>
          <button type="button" role="tab" aria-selected="${activeTab === 'summary'}" class="tab-btn ${activeTab === 'summary' ? 'active' : ''}" data-tab="summary">📚 الملخص الدقيق</button>
          <button type="button" role="tab" aria-selected="${activeTab === 'traps'}" class="tab-btn ${activeTab === 'traps' ? 'active' : ''}" data-tab="traps">⚡ لخبطة الامتحان (${s.traps.length})</button>
          <button type="button" role="tab" aria-selected="${activeTab === 'quiz'}" class="tab-btn ${activeTab === 'quiz' ? 'active' : ''}" data-tab="quiz">🎯 اختبر نفسك (${s.questions.filter(x => x.options).length} كويز · ${s.questions.filter(x => !x.options).length} مقالي)</button>
          <button type="button" role="tab" aria-selected="${activeTab === 'poster'}" class="tab-btn ${activeTab === 'poster' ? 'active' : ''}" data-tab="poster">🖼️ صورة الملخص</button>
        </div>
        <div class="detail-body">${body}</div>
      </article>`;
  }

  function renderOverview() {
    const ov = DATA.overview;
    const spec = ov.exam_spec;
    const src = imgUrl(ov.filename);
    const label = `${ov.code} · ${ov.title}`;

    document.getElementById('overviewMount').innerHTML = `
      <article class="detail-panel">
        <div class="detail-head" style="background:${esc(ov.color)}">
          <div>
            <div class="detail-head-meta">${esc(ov.badge)} · صورة رقم ${esc(ov.code)}</div>
            <h2>${esc(ov.title)}</h2>
            <p>${esc(ov.subtitle)}</p>
          </div>
        </div>
        <div class="detail-body">
          <div class="bp-grid">
            <div class="bp-card"><small>المجموع الكلي</small><strong>${esc(spec.total_marks)}</strong></div>
            <div class="bp-card"><small>توزيع التقييم</small><strong>${esc(spec.split)}</strong></div>
            <div class="bp-card"><small>شكل الورقة</small><strong>${esc(spec.paper_split)}</strong></div>
            <div class="bp-card"><small>زمن اللجان</small><strong>${esc(spec.duration)}</strong></div>
          </div>

          <div class="sec-card">
            <h3>أبرز التعديلات والملاحظات في امتحان 2026 / 2027</h3>
            <div class="tips-list">
              ${spec.highlights.map((h, i) => `<div class="tip-row"><div class="tip-num">${i + 1}</div><div>${esc(h)}</div></div>`).join('')}
            </div>
          </div>

          <div class="sec-card">
            <h3>المواد المضافة للمجموع (600 درجة)</h3>
            <div class="table-wrap">
              <table class="clean">
                <thead><tr><th>المادة</th><th>الدرجة</th><th>أهم الأجزاء</th></tr></thead>
                <tbody>
                  ${ov.graded_subjects.map(g => `<tr><td><strong>${esc(g.name)}</strong></td><td>${esc(g.marks)}</td><td>${esc(g.units)}</td></tr>`).join('')}
                </tbody>
              </table>
            </div>
          </div>

          <div class="sec-card">
            <h3>المواد غير المضافة للمجموع (نجاح ورسوب)</h3>
            <div class="table-wrap">
              <table class="clean">
                <thead><tr><th>المادة</th><th>الحالة</th><th>أهم الأجزاء</th></tr></thead>
                <tbody>
                  ${ov.ungraded_subjects.map(u => `<tr><td><strong>${esc(u.name)}</strong></td><td>${esc(u.status)}</td><td>${esc(u.units)}</td></tr>`).join('')}
                </tbody>
              </table>
            </div>
          </div>

          <div class="sec-card">
            <h3>نصائح ذهبية لليلة الامتحان وداخل اللجنة</h3>
            <div class="tips-list">
              ${ov.golden_tips.map((t, i) => `<div class="tip-row"><div class="tip-num" style="background:var(--accent)">${i + 1}</div><div>${esc(t)}</div></div>`).join('')}
            </div>
          </div>

          <div class="sec-card">
            <h3>بوستر خريطة الامتحانات (00)</h3>
            <div class="poster-preview">
              <img src="${src}" alt="${esc(ov.title)}" loading="lazy" decoding="async" data-lightbox="${esc(src)}" data-title="${esc(label)}" data-file="${esc(ov.filename)}" />
              <div class="poster-actions">
                <button type="button" class="btn" data-lightbox="${esc(src)}" data-title="${esc(label)}" data-file="${esc(ov.filename)}">تكبير البوستر ↗</button>
                <a class="btn btn-primary" href="${src}" download="${esc(ov.filename)}">تحميل خريطة الامتحانات</a>
              </div>
            </div>
          </div>
        </div>
      </article>`;
  }

  function renderGallery() {
    const items = [
      { title: '00 · خريطة الامتحانات 2027', file: DATA.overview.filename },
      ...DATA.subjects.map(s => ({ title: `${s.code} · ${s.title}`, file: s.filename }))
    ];
    document.getElementById('galleryGrid').innerHTML = items.map(it => {
      const src = imgUrl(it.file);
      return `
        <div class="gal-card">
          <button type="button" class="gal-img-btn" data-lightbox="${esc(src)}" data-title="${esc(it.title)}" data-file="${esc(it.file)}" aria-label="تكبير ${esc(it.title)}">
            <img src="${src}" alt="${esc(it.title)}" loading="lazy" decoding="async" />
          </button>
          <div class="gal-foot">
            <span>${esc(it.title)}</span>
            <div class="gal-links">
              <button type="button" data-lightbox="${esc(src)}" data-title="${esc(it.title)}" data-file="${esc(it.file)}">تكبير ↗</button>
              <a href="${src}" download="${esc(it.file)}" aria-label="تحميل ${esc(it.title)}">تحميل</a>
            </div>
          </div>
        </div>`;
    }).join('');
  }

  function getFlashcards() {
    const cards = [];
    const overview = DATA.overview;
    overview.exam_spec.highlights.forEach((text, i) => {
      cards.push({
        subject: 'overview',
        category: 'overview',
        title: overview.title,
        filename: overview.filename,
        question: `ما أبرز ملاحظة امتحانية رقم ${i + 1}؟`,
        answer: text
      });
    });
    overview.golden_tips.forEach((text, i) => {
      cards.push({
        subject: 'overview',
        category: 'overview',
        title: overview.title,
        filename: overview.filename,
        question: `ما النصيحة الذهبية رقم ${i + 1} قبل الامتحان أو أثناءه؟`,
        answer: text
      });
    });

    DATA.subjects.forEach(subject => {
      subject.sections.forEach(section => {
        section.items.forEach(([heading, content]) => {
          cards.push({
            subject: subject.id,
            category: subject.category,
            title: subject.title,
            filename: subject.filename,
            question: `في ${section.heading}، ما أهم ما يجب معرفته عن «${heading}»؟`,
            answer: content
          });
        });
      });
      subject.traps.forEach(([heading, content]) => {
        cards.push({
          subject: subject.id,
          category: subject.category,
          title: subject.title,
          filename: subject.filename,
          question: `ما اللخبطة الشائعة في «${heading}»؟`,
          answer: content
        });
      });
      subject.questions.forEach(question => {
        const answer = question.options
          ? `الإجابة الصحيحة: ${question.options[question.ans]}. ${question.exp}`
          : question.answer;
        cards.push({
          subject: subject.id,
          category: subject.category,
          title: subject.title,
          filename: subject.filename,
          question: question.q,
          answer
        });
      });
    });
    return cards;
  }

  function renderFlashcards() {
    const filter = document.getElementById('flashcardSubjectSelect').value;
    const cards = getFlashcards().filter(card => {
      if (filter === 'all' || filter === 'overview') return filter === 'all' || card.category === 'overview';
      return card.category === filter;
    });
    const mount = document.getElementById('flashcardsMount');
    if (!cards.length) {
      mount.innerHTML = '<div class="empty-state">مفيش بطاقات للمادة دي حالياً.</div>';
      return;
    }

    flashcardIndex = Math.min(flashcardIndex, cards.length - 1);
    const card = cards[flashcardIndex];
    const src = imgUrl(card.filename);
    mount.innerHTML = `
      <article class="flashcard ${flashcardRevealed ? 'revealed' : ''}">
        <div class="flashcard-source">
          <img src="${src}" alt="صورة ملخص ${esc(card.title)}" loading="lazy" decoding="async" data-lightbox="${esc(src)}" data-title="${esc(card.title)}" data-file="${esc(card.filename)}" />
          <span>${esc(card.title)}</span>
          <span class="flashcard-count">${flashcardIndex + 1} / ${cards.length}</span>
        </div>
        <div class="flashcard-content">
          <span class="flashcard-label">${flashcardRevealed ? 'الإجابة' : 'السؤال'}</span>
          <p>${esc(flashcardRevealed ? card.answer : card.question)}</p>
          <button type="button" class="btn btn-primary" data-flashcard-reveal>${flashcardRevealed ? 'إخفاء الإجابة' : 'إظهار الإجابة'}</button>
        </div>
      </article>
      <div class="flashcard-navigation">
        <button type="button" class="btn" data-flashcard-step="-1" ${flashcardIndex === 0 ? 'disabled' : ''}>السابق</button>
        <button type="button" class="btn" data-flashcard-step="1" ${flashcardIndex === cards.length - 1 ? 'disabled' : ''}>التالي</button>
      </div>`;
  }

  const lightbox = document.getElementById('lightbox');
  const lbImg = document.getElementById('lbImg');
  const lbTitle = document.getElementById('lbTitle');
  const lbDownload = document.getElementById('lbDownload');

  function openLB(src, title, file) {
    lbImg.src = src;
    lbImg.alt = title || 'صورة مكبرة';
    lbTitle.textContent = title || 'صورة الملخص';
    lbDownload.href = src;
    lbDownload.setAttribute('download', file || 'poster.jpg');
    lightbox.classList.add('open');
    document.body.style.overflow = 'hidden';
    document.getElementById('lbClose').focus();
  }

  function closeLB() {
    lightbox.classList.remove('open');
    document.body.style.overflow = '';
  }

  document.getElementById('lbClose').addEventListener('click', closeLB);
  lightbox.addEventListener('click', e => {
    if (e.target === lightbox) closeLB();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && lightbox.classList.contains('open')) closeLB();
  });

  // Delegated click handler
  document.addEventListener('click', e => {
    const nav = e.target.closest('[data-nav]');
    if (nav) {
      e.preventDefault();
      showSection(nav.dataset.nav);
      return;
    }

    const filterBtn = e.target.closest('[data-filter]');
    if (filterBtn) {
      currentFilter = filterBtn.dataset.filter;
      document.querySelectorAll('.pill').forEach(p => {
        const active = p === filterBtn;
        p.classList.toggle('active', active);
        p.setAttribute('aria-pressed', String(active));
      });
      renderCards();
      return;
    }

    const subBtn = e.target.closest('[data-subject]');
    if (subBtn) {
      selectSubject(subBtn.dataset.subject, true);
      return;
    }

    const tabBtn = e.target.closest('[data-tab]');
    if (tabBtn) {
      activeTab = tabBtn.dataset.tab;
      renderDetail();
      return;
    }

    const revealBtn = e.target.closest('[data-flashcard-reveal]');
    if (revealBtn) {
      flashcardRevealed = !flashcardRevealed;
      renderFlashcards();
      return;
    }

    const flashcardStep = e.target.closest('[data-flashcard-step]');
    if (flashcardStep) {
      flashcardIndex += Number(flashcardStep.dataset.flashcardStep);
      flashcardRevealed = false;
      renderFlashcards();
      return;
    }

    const trapBtn = e.target.closest('[data-trap]');
    if (trapBtn) {
      const key = trapBtn.dataset.trap;
      masteredTraps[key] = !masteredTraps[key];
      storage.set('sec1_traps', masteredTraps);
      renderProgress();
      renderDetail();
      return;
    }

    const quizBtn = e.target.closest('[data-quiz]');
    if (quizBtn) {
      const key = quizBtn.dataset.quiz;
      quizAnswers[key] = Number(quizBtn.dataset.opt);
      storage.set('sec1_quiz', quizAnswers);
      renderProgress();
      renderDetail();
      return;
    }

    const lbEl = e.target.closest('[data-lightbox]');
    if (lbEl) {
      openLB(lbEl.dataset.lightbox, lbEl.dataset.title, lbEl.dataset.file);
    }
  });

  document.getElementById('searchInput').addEventListener('input', renderCards);
  document.getElementById('flashcardSubjectSelect').addEventListener('change', () => {
    flashcardIndex = 0;
    flashcardRevealed = false;
    renderFlashcards();
  });

  const resetBtn = document.getElementById('resetBtn');
  resetBtn.addEventListener('click', () => {
    if (!resetArmed) {
      resetArmed = true;
      resetBtn.textContent = 'تأكيد المسح؟';
      resetBtn.classList.add('confirm-warn');
      clearTimeout(resetTimer);
      resetTimer = setTimeout(() => {
        resetArmed = false;
        resetBtn.textContent = 'إعادة ضبط';
        resetBtn.classList.remove('confirm-warn');
      }, 3500);
      return;
    }
    clearTimeout(resetTimer);
    resetArmed = false;
    resetBtn.textContent = 'إعادة ضبط';
    resetBtn.classList.remove('confirm-warn');
    quizAnswers = {};
    masteredTraps = {};
    storage.set('sec1_quiz', quizAnswers);
    storage.set('sec1_traps', masteredTraps);
    renderProgress();
    renderDetail();
  });

  function applyHash() {
    const h = decodeURIComponent(location.hash.replace(/^#/, ''));
    if (h === 'gallery' || h === 'overview' || h === 'flashcards') {
      showSection(h, false);
    } else if (h && DATA.subjects.some(s => s.id === h)) {
      selectedId = h;
      showSection('subjects', false);
    }
  }
  window.addEventListener('hashchange', applyHash);

  renderProgress();
  renderCards();
  renderDetail();
  applyHash();
})();
