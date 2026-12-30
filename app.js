(() => {
  'use strict';

  const DATA = window.SITE_DATA;
  if (!DATA) return;

  const ARABIC_OPTS = ['أ', 'ب', 'جـ', 'د', 'هـ'];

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
  let currentCardFilter = 'all';
  let currentSection = 'subjects';
  let selectedId = DATA.subjects[0].id;
  let activeTab = 'exam';
  let activeCardIndex = 0;
  let quizAnswers = storage.get('sec1_quiz', {});
  let masteredTraps = storage.get('sec1_traps', {});
  let resetArmed = false;
  let resetTimer = null;
  let toastTimer = null;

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

  document.getElementById('printBtn').addEventListener('click', () => {
    document.body.classList.remove('printing-single-card');
    window.print();
  });

  function esc(t) {
    return String(t).replace(/[&<>"']/g, c => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[c]));
  }

  function showToast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  function getAllCards() {
    return [DATA.overview, ...DATA.subjects];
  }

  function getCardById(id) {
    return getAllCards().find(item => item.id === id) || DATA.overview;
  }

  function showSection(name, updateHash = true) {
    currentSection = name;
    ['subjects', 'overview', 'gallery'].forEach(k => {
      document.getElementById('view-' + k).style.display = (k === name) ? 'block' : 'none';
      const navBtn = document.getElementById('nav-' + k);
      if (navBtn) navBtn.classList.toggle('active-nav', k === name);
    });
    if (name === 'gallery') renderGallery();
    if (name === 'overview') renderOverview();
    if (updateHash) {
      const targetHash = name === 'subjects' ? `#${selectedId}` : (name === 'gallery' ? '#cards' : `#${name}`);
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
      body = `
        <div class="poster-toolbar">
          <p class="poster-hint">بطاقة ملخص HTML واضحة تدعم الوضع الداكن والتكبير والنسخ والطباعة كـ PDF.</p>
          <div class="poster-actions">
            <button type="button" class="btn" data-open-card="${esc(s.id)}">عرض بملء الشاشة ↗</button>
            <button type="button" class="btn" data-copy-card="${esc(s.id)}">نسخ الملخص</button>
            <button type="button" class="btn btn-primary" data-print-card="${esc(s.id)}">طباعة / PDF</button>
          </div>
        </div>
        ${buildPosterCardHTML(s)}`;
    }

    document.getElementById('detailMount').innerHTML = `
      <article class="detail-panel">
        <div class="detail-head" style="background:${esc(s.color)}">
          <div>
            <div class="detail-head-meta">${esc(s.badge)} · بطاقة رقم ${esc(s.code)}</div>
            <h2>${esc(s.title)}</h2>
            <p>${esc(s.subtitle)}</p>
          </div>
        </div>
        <div class="tab-bar" role="tablist" aria-label="أقسام المادة">
          <button type="button" role="tab" aria-selected="${activeTab === 'exam'}" class="tab-btn ${activeTab === 'exam' ? 'active' : ''}" data-tab="exam">📋 هيجي الامتحان إزاي؟</button>
          <button type="button" role="tab" aria-selected="${activeTab === 'summary'}" class="tab-btn ${activeTab === 'summary' ? 'active' : ''}" data-tab="summary">📚 الملخص الدقيق</button>
          <button type="button" role="tab" aria-selected="${activeTab === 'traps'}" class="tab-btn ${activeTab === 'traps' ? 'active' : ''}" data-tab="traps">⚡ لخبطة الامتحان (${s.traps.length})</button>
          <button type="button" role="tab" aria-selected="${activeTab === 'quiz'}" class="tab-btn ${activeTab === 'quiz' ? 'active' : ''}" data-tab="quiz">🎯 اختبر نفسك (${s.questions.filter(x => x.options).length} كويز · ${s.questions.filter(x => !x.options).length} مقالي)</button>
          <button type="button" role="tab" aria-selected="${activeTab === 'poster'}" class="tab-btn ${activeTab === 'poster' ? 'active' : ''}" data-tab="poster">🗂️ بطاقة الملخص</button>
        </div>
        <div class="detail-body" role="tabpanel">${body}</div>
      </article>`;
  }

  function fmtMetric(text) {
    return esc(text)
      .replace(/(\d+%)/g, '<span class="ltr-num">$1</span>')
      .replace(/\(([^()]{1,24})\)/g, '<span class="bidi-paren">($1)</span>');
  }

  function buildPosterCardHTML(item) {
    const allCards = getAllCards();
    const cardNumber = allCards.findIndex(c => c.id === item.id) + 1;
    const totalCards = allCards.length;
    const styleVars = `--card-bg:${esc(item.color || '#0F4C5C')}; --card-accent:${esc(item.accent || '#C86D2D')};`;

    if (item.category === 'overview') {
      const spec = item.exam_spec;
      return `
        <article class="poster-card" style="${styleVars}">
          <div class="poster-card-head">
            <div class="poster-card-head-main">
              <div class="poster-card-kicker">
                <span class="poster-pill highlight">${esc(item.badge)}</span>
                <span class="poster-pill">الصف الأول الثانوي · الترم الأول 2026 / 2027</span>
              </div>
              <h3>${esc(item.title)}</h3>
              <p>${esc(item.subtitle)}</p>
            </div>
            <div class="poster-card-num" aria-hidden="true">
              <strong>${esc(item.code)}</strong>
              <small>الخريطة</small>
            </div>
          </div>

          <div class="poster-card-body">
            <div class="poster-block">
              <h4 class="poster-block-title"><span class="dot"></span>نظرة سريعة على نظام التقييم والامتحانات</h4>
              <div class="poster-metrics-row">
                <div class="poster-metric-box"><small>المجموع الكلي</small><strong>${fmtMetric(spec.total_marks)}</strong></div>
                <div class="poster-metric-box"><small>توزيع التقييم</small><strong>${fmtMetric(spec.split)}</strong></div>
                <div class="poster-metric-box"><small>شكل الورقة</small><strong>${fmtMetric(spec.paper_split)}</strong></div>
                <div class="poster-metric-box"><small>زمن اللجان</small><strong>${fmtMetric(spec.duration)}</strong></div>
              </div>
              <div class="poster-sec-grid">
                ${spec.highlights.map((h, i) => `
                  <div class="poster-lesson-box">
                    <h4>ملاحظة ${i + 1}</h4>
                    <p>${esc(h)}</p>
                  </div>`).join('')}
              </div>
            </div>

            <div class="poster-block">
              <h4 class="poster-block-title"><span class="dot"></span>المواد الأساسية المضافة للمجموع (6 مواد — 600 درجة)</h4>
              <div class="table-wrap" style="margin-bottom:0;">
                <table class="clean">
                  <thead><tr><th>المادة</th><th>الدرجة</th><th>ملخص المحتوى المقرر</th></tr></thead>
                  <tbody>
                    ${item.graded_subjects.map(g => `<tr><td><strong>${esc(g.name)}</strong></td><td>${esc(g.marks)}</td><td>${esc(g.units)}</td></tr>`).join('')}
                  </tbody>
                </table>
              </div>
            </div>

            <div class="poster-block">
              <h4 class="poster-block-title"><span class="dot"></span>المواد غير المضافة للمجموع (نجاح ورسوب)</h4>
              <div class="table-wrap" style="margin-bottom:0;">
                <table class="clean">
                  <thead><tr><th>المادة</th><th>الحالة</th><th>أهم الوحدات والمحتوى</th></tr></thead>
                  <tbody>
                    ${item.ungraded_subjects.map(u => `<tr><td><strong>${esc(u.name)}</strong></td><td>${esc(u.status)}</td><td>${esc(u.units)}</td></tr>`).join('')}
                  </tbody>
                </table>
              </div>
            </div>

            <div class="poster-block poster-traps-block">
              <h4 class="poster-block-title"><span class="dot"></span>قواعد ذهبية لتقفيل الامتحان وتجنّب اللخبطة</h4>
              <div class="poster-traps-grid">
                ${item.golden_tips.map((t, i) => `
                  <div class="poster-trap-item">
                    <strong>قاعدة ذهبية #${i + 1}</strong>
                    <p>${esc(t)}</p>
                  </div>`).join('')}
              </div>
            </div>
          </div>

          <div class="poster-card-foot">
            <span>أوائل أولى ثانوي الشامل · 2026 / 2027</span>
            <span>بطاقة رقم <span class="ltr-num">${cardNumber} / ${totalCards}</span> · خريطة الامتحانات</span>
          </div>
        </article>`;
    }

    const spec = item.exam_spec;
    const mcqs = item.questions.filter(q => q.options).slice(0, 2);
    const essays = item.questions.filter(q => !q.options).slice(0, 1);
    const sampleQs = [...mcqs, ...essays];
    const totalMcq = item.questions.filter(q => q.options).length;
    const totalEssay = item.questions.length - totalMcq;

    return `
      <article class="poster-card" style="${styleVars}">
        <div class="poster-card-head">
          <div class="poster-card-head-main">
            <div class="poster-card-kicker">
              <span class="poster-pill highlight">${esc(item.badge)}</span>
              <span class="poster-pill">الصف الأول الثانوي · الترم الأول 2026 / 2027</span>
            </div>
            <h3>${esc(item.title)}</h3>
            <p>${esc(item.subtitle)}</p>
          </div>
          <div class="poster-card-num" aria-hidden="true">
            <strong>${esc(item.code)}</strong>
            <small>${item.category === 'graded' ? 'مضافة' : 'غير مضافة'}</small>
          </div>
        </div>

        <div class="poster-card-body">
          <div class="poster-block">
            <h4 class="poster-block-title"><span class="dot"></span>هيجي الامتحان إزاي؟ (مواصفات الورقة الامتحانية)</h4>
            <div class="poster-metrics-row">
              <div class="poster-metric-box"><small>الدرجة / الحالة</small><strong>${fmtMetric(spec.paper_marks)}</strong></div>
              <div class="poster-metric-box"><small>زمن الامتحان</small><strong>${fmtMetric(spec.duration)}</strong></div>
              <div class="poster-metric-box"><small>الموضوعي (اختر)</small><strong>${fmtMetric(spec.mcq)}</strong></div>
              <div class="poster-metric-box"><small>المقالي</small><strong>${fmtMetric(spec.essay)}</strong></div>
            </div>
            <div class="poster-how"><strong>مفتاح الورقة:</strong> ${esc(spec.how_it_comes)}</div>
          </div>

          ${item.sections.map(sec => `
            <div class="poster-block">
              <h4 class="poster-block-title"><span class="dot"></span>${esc(sec.heading)}</h4>
              <div class="poster-sec-grid">
                ${sec.items.map(([h, b]) => `
                  <div class="poster-lesson-box">
                    <h4>${esc(h)}</h4>
                    <p>${esc(b)}</p>
                  </div>`).join('')}
              </div>
            </div>`).join('')}

          <div class="poster-block poster-traps-block">
            <h4 class="poster-block-title"><span class="dot"></span>لخبطة الامتحان والأفخاخ الشائعة (${item.traps.length})</h4>
            <div class="poster-traps-grid">
              ${item.traps.map(([h, b]) => `
                <div class="poster-trap-item">
                  <strong>⚠ ${esc(h)}</strong>
                  <p>${esc(b)}</p>
                </div>`).join('')}
            </div>
          </div>

          ${sampleQs.length ? `
          <div class="poster-block">
            <h4 class="poster-block-title"><span class="dot"></span>نماذج من أهم الأسئلة المتكررة (من أصل ${totalMcq} كويز · ${totalEssay} مقالي)</h4>
            <div class="poster-samples-grid">
              ${sampleQs.map(q => {
                const ansText = q.options
                  ? `الإجابة: ${ARABIC_OPTS[q.ans]}) ${q.options[q.ans]} — ${q.exp}`
                  : `نموذج الإجابة: ${q.answer}`;
                return `
                  <div class="poster-sample-q">
                    <span class="poster-sample-tag">${esc(q.type)}</span>
                    <strong>${esc(q.q)}</strong>
                    <div class="poster-sample-ans">${esc(ansText)}</div>
                  </div>`;
              }).join('')}
            </div>
          </div>` : ''}
        </div>

        <div class="poster-card-foot">
          <span>أوائل أولى ثانوي الشامل · 2026 / 2027 · ${esc(item.title)}</span>
          <span>بطاقة رقم <span class="ltr-num">${cardNumber} / ${totalCards}</span> · ${totalMcq} كويز · ${totalEssay} مقالي</span>
        </div>
      </article>`;
  }

  function buildCardTextSummary(item) {
    const lines = [
      `📌 ${item.code} · ${item.title}`,
      `${item.subtitle}`,
      `— ${item.badge}`,
      ''
    ];
    if (item.category === 'overview') {
      const s = item.exam_spec;
      lines.push('📋 نظام الامتحانات:');
      lines.push(`• المجموع: ${s.total_marks}`);
      lines.push(`• التقييم: ${s.split}`);
      lines.push(`• الورقة: ${s.paper_split}`);
      lines.push(`• الزمن: ${s.duration}`);
      lines.push('', '⭐ أبرز التعديلات:');
      s.highlights.forEach((h, i) => lines.push(`${i + 1}. ${h}`));
      lines.push('', '💡 قواعد ذهبية:');
      item.golden_tips.forEach((t, i) => lines.push(`${i + 1}. ${t}`));
    } else {
      const s = item.exam_spec;
      lines.push('📋 مواصفات الامتحان:');
      lines.push(`• الدرجة/الحالة: ${s.paper_marks}`);
      lines.push(`• الزمن: ${s.duration}`);
      lines.push(`• الموضوعي: ${s.mcq}`);
      lines.push(`• المقالي: ${s.essay}`);
      lines.push(`• مفتاح الورقة: ${s.how_it_comes}`);
      item.sections.forEach(sec => {
        lines.push('', `📚 ${sec.heading}:`);
        sec.items.forEach(([h, b]) => lines.push(`- ${h}: ${b}`));
      });
      lines.push('', '⚡ لخبطة الامتحان:');
      item.traps.forEach(([h, b]) => lines.push(`⚠ ${h}: ${b}`));
    }
    lines.push('', 'المصدر: أوائل أولى ثانوي 2026/2027 — https://ahmedhanyaboamaar-ai.github.io/awael-sec1-2027/');
    return lines.join('\n');
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(() => true).catch(() => false);
    }
    return new Promise(resolve => {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        resolve(ok);
      } catch {
        resolve(false);
      }
    });
  }

  function printSingleCard(id) {
    const item = getCardById(id);
    const container = document.getElementById('printCardContainer');
    container.innerHTML = buildPosterCardHTML(item);
    document.body.classList.add('printing-single-card');
    const cleanup = () => {
      document.body.classList.remove('printing-single-card');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
    setTimeout(cleanup, 1200);
  }

  function renderOverview() {
    const ov = DATA.overview;
    const spec = ov.exam_spec;

    document.getElementById('overviewMount').innerHTML = `
      <article class="detail-panel">
        <div class="detail-head" style="background:${esc(ov.color)}">
          <div>
            <div class="detail-head-meta">${esc(ov.badge)} · بطاقة رقم ${esc(ov.code)}</div>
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
            <h3>بطاقة خريطة الامتحانات (00)</h3>
            <div class="poster-toolbar">
              <p class="poster-hint">بطاقة HTML تفاعلية واضحة يمكنك تكبيرها أو نسخها أو طباعتها كـ PDF.</p>
              <div class="poster-actions">
                <button type="button" class="btn" data-open-card="${esc(ov.id)}">عرض بملء الشاشة ↗</button>
                <button type="button" class="btn" data-copy-card="${esc(ov.id)}">نسخ الملخص</button>
                <button type="button" class="btn btn-primary" data-print-card="${esc(ov.id)}">طباعة / PDF</button>
              </div>
            </div>
            ${buildPosterCardHTML(ov)}
          </div>
        </div>
      </article>`;
  }

  function renderGallery() {
    const allCards = getAllCards();
    const filtered = allCards.filter(item => {
      if (currentCardFilter === 'all') return true;
      return item.category === currentCardFilter;
    });

    const grid = document.getElementById('galleryGrid');
    if (!filtered.length) {
      grid.innerHTML = `<div class="empty-state">لا توجد بطاقات في هذا القسم حالياً.</div>`;
      return;
    }

    grid.innerHTML = filtered.map(item => {
      const isOverview = item.category === 'overview';
      const styleVars = `--card-bg:${esc(item.color || '#0F4C5C')}; --card-accent:${esc(item.accent || '#C86D2D')};`;
      const badgeShort = isOverview ? 'الدليل الشامل' : (item.category === 'graded' ? 'مضافة · 100 درجة' : 'غير مضافة');

      const specsHTML = isOverview
        ? `
          <div class="sum-spec-chip"><small>المجموع الكلي</small><strong>600 درجة (6 مواد)</strong></div>
          <div class="sum-spec-chip"><small>شكل الورقة</small><strong>50% موضوعي / 50% مقالي</strong></div>`
        : `
          <div class="sum-spec-chip"><small>الدرجة / الحالة</small><strong>${esc(item.exam_spec.paper_marks)}</strong></div>
          <div class="sum-spec-chip"><small>زمن الامتحان</small><strong>${esc(item.exam_spec.duration)}</strong></div>`;

      const outlineItems = isOverview
        ? item.exam_spec.highlights.slice(0, 3)
        : item.sections.flatMap(sec => sec.items.map(([h]) => h)).slice(0, 4);

      const mcqCount = isOverview ? 0 : item.questions.filter(q => q.options).length;
      const essayCount = isOverview ? 0 : item.questions.length - mcqCount;

      const statsHTML = isOverview
        ? `
          <span class="sum-stat-pill">${item.graded_subjects.length} مواد مضافة</span>
          <span class="sum-stat-pill">${item.ungraded_subjects.length} مسارات غير مضافة</span>
          <span class="sum-stat-pill">${item.golden_tips.length} قواعد ذهبية</span>`
        : `
          <span class="sum-stat-pill">${item.sections.length} أقسام ملخص</span>
          <span class="sum-stat-pill">${item.traps.length} لخبطة</span>
          <span class="sum-stat-pill">${mcqCount} كويز · ${essayCount} مقالي</span>`;

      const jumpAction = isOverview
        ? `<button type="button" class="btn" data-nav="overview">الخريطة</button>`
        : `<button type="button" class="btn" data-jump-subject="${esc(item.id)}">المادة</button>`;

      return `
        <article class="sum-card" style="${styleVars}">
          <button type="button" class="sum-card-head" data-open-card="${esc(item.id)}" aria-label="عرض بطاقة ${esc(item.title)}">
            <div class="sum-card-top">
              <span class="sum-card-code">${esc(item.code)}</span>
              <span class="sum-card-badge">${esc(badgeShort)}</span>
            </div>
            <h3>${esc(item.title)}</h3>
            <p>${esc(item.subtitle)}</p>
          </button>
          <div class="sum-card-body">
            <div class="sum-card-specs">${specsHTML}</div>
            <div class="sum-card-outline">
              ${outlineItems.map(line => `<div class="sum-outline-item"><span class="sum-outline-dot"></span><span>${esc(line)}</span></div>`).join('')}
            </div>
            <div class="sum-card-stats">${statsHTML}</div>
          </div>
          <div class="sum-card-foot">
            <button type="button" class="btn btn-primary" data-open-card="${esc(item.id)}">عرض البطاقة ↗</button>
            <div class="sum-card-foot-links">
              ${jumpAction}
              <button type="button" class="btn" data-print-card="${esc(item.id)}" title="طباعة البطاقة أو حفظها PDF">طباعة</button>
            </div>
          </div>
        </article>`;
    }).join('');
  }

  const cardModal = document.getElementById('cardModal');
  const cmTitle = document.getElementById('cmTitle');
  const cmCounter = document.getElementById('cmCounter');
  const cmBody = document.getElementById('cmBody');
  const cmPrev = document.getElementById('cmPrev');
  const cmNext = document.getElementById('cmNext');

  function renderModalCard() {
    const allCards = getAllCards();
    activeCardIndex = Math.max(0, Math.min(activeCardIndex, allCards.length - 1));
    const item = allCards[activeCardIndex];
    cmTitle.textContent = `${item.code} · ${item.title}`;
    cmCounter.textContent = `${activeCardIndex + 1} / ${allCards.length}`;
    cmBody.innerHTML = buildPosterCardHTML(item);
    cmPrev.disabled = activeCardIndex === 0;
    cmNext.disabled = activeCardIndex === allCards.length - 1;
    cardModal.scrollTop = 0;
  }

  function openCardModal(id) {
    const allCards = getAllCards();
    const idx = allCards.findIndex(c => c.id === id);
    activeCardIndex = idx >= 0 ? idx : 0;
    renderModalCard();
    cardModal.classList.add('open');
    document.body.style.overflow = 'hidden';
    document.getElementById('cmClose').focus();
  }

  function closeCardModal() {
    cardModal.classList.remove('open');
    document.body.style.overflow = '';
  }

  document.getElementById('cmClose').addEventListener('click', closeCardModal);
  cmPrev.addEventListener('click', () => {
    if (activeCardIndex > 0) {
      activeCardIndex--;
      renderModalCard();
    }
  });
  cmNext.addEventListener('click', () => {
    const allCards = getAllCards();
    if (activeCardIndex < allCards.length - 1) {
      activeCardIndex++;
      renderModalCard();
    }
  });
  document.getElementById('cmCopy').addEventListener('click', async () => {
    const item = getAllCards()[activeCardIndex];
    const ok = await copyText(buildCardTextSummary(item));
    showToast(ok ? 'تم نسخ ملخص البطاقة بنجاح ✓' : 'تعذّر النسخ، حاول يدوياً.');
  });
  document.getElementById('cmPrint').addEventListener('click', () => {
    const item = getAllCards()[activeCardIndex];
    printSingleCard(item.id);
  });

  cardModal.addEventListener('click', e => {
    if (e.target === cardModal) closeCardModal();
  });
  document.addEventListener('keydown', e => {
    if (!cardModal.classList.contains('open')) return;
    if (e.key === 'Escape') closeCardModal();
    if (e.key === 'ArrowRight' && activeCardIndex > 0) {
      activeCardIndex--;
      renderModalCard();
    }
    if (e.key === 'ArrowLeft' && activeCardIndex < getAllCards().length - 1) {
      activeCardIndex++;
      renderModalCard();
    }
  });

  // Delegated click handler
  document.addEventListener('click', async e => {
    const nav = e.target.closest('[data-nav]');
    if (nav) {
      e.preventDefault();
      showSection(nav.dataset.nav);
      return;
    }

    const filterBtn = e.target.closest('[data-filter]');
    if (filterBtn) {
      currentFilter = filterBtn.dataset.filter;
      document.querySelectorAll('[data-filter]').forEach(p => {
        const active = p === filterBtn;
        p.classList.toggle('active', active);
        p.setAttribute('aria-pressed', String(active));
      });
      renderCards();
      return;
    }

    const cardFilterBtn = e.target.closest('[data-card-filter]');
    if (cardFilterBtn) {
      currentCardFilter = cardFilterBtn.dataset.cardFilter;
      document.querySelectorAll('[data-card-filter]').forEach(p => {
        const active = p === cardFilterBtn;
        p.classList.toggle('active', active);
        p.setAttribute('aria-pressed', String(active));
      });
      renderGallery();
      return;
    }

    const subBtn = e.target.closest('[data-subject]');
    if (subBtn) {
      selectSubject(subBtn.dataset.subject, true);
      return;
    }

    const jumpBtn = e.target.closest('[data-jump-subject]');
    if (jumpBtn) {
      activeTab = 'summary';
      selectSubject(jumpBtn.dataset.jumpSubject, true);
      return;
    }

    const tabBtn = e.target.closest('[data-tab]');
    if (tabBtn) {
      activeTab = tabBtn.dataset.tab;
      renderDetail();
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

    const openCardBtn = e.target.closest('[data-open-card]');
    if (openCardBtn) {
      openCardModal(openCardBtn.dataset.openCard);
      return;
    }

    const copyCardBtn = e.target.closest('[data-copy-card]');
    if (copyCardBtn) {
      const item = getCardById(copyCardBtn.dataset.copyCard);
      const ok = await copyText(buildCardTextSummary(item));
      showToast(ok ? 'تم نسخ ملخص البطاقة بنجاح ✓' : 'تعذّر النسخ، حاول يدوياً.');
      return;
    }

    const printCardBtn = e.target.closest('[data-print-card]');
    if (printCardBtn) {
      printSingleCard(printCardBtn.dataset.printCard);
    }
  });

  document.getElementById('searchInput').addEventListener('input', renderCards);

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
    if (h === 'gallery' || h === 'cards') {
      showSection('gallery', false);
    } else if (h === 'overview') {
      showSection('overview', false);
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
