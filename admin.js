/* ==========================================================================
   iPariksha — Teacher Admin, Master Control, Bulk Importer & Overlap Guard
   ========================================================================== */

(function () {
  'use strict';

  const CONFIG_KEY = 'ipariksha_live_config_v5';
  const PENDING_OAUTH_KEY = 'ipariksha_pending_oauth_batch_v5';
  const MAX_COMPRESSED_FILE_KB = 400;

  let questionDrafts = [createBlankQuestionDraft()];
  let activeAdminTab = 'publish-test';
  let activePaperMode = 'pdf_omr';
  let editingAssessmentId = null;
  let editingStudentId = null;
  let editingMaterialId = null;
  let lastPdfUrl = null;
  let lastPdfName = null;

  function createBlankQuestionDraft() {
    return {
      prompt: '',
      options: ['', '', '', ''],
      correct_index: 0
    };
  }

  let supabaseSchemaReady = false;
  let pendingDevAvatarUrl = null;

  // ------------------------------------------------------------------------
  // Live Supabase Connection Helpers (delegating to supabase-client.js)
  // ------------------------------------------------------------------------
  function sbClient() {
    return window.iParikshaSupabase;
  }

  function loadLiveConfig() {
    return sbClient() ? sbClient().loadConfig() : null;
  }

  function saveLiveConfig(cfg, remember) {
    if (sbClient()) sbClient().saveConfig(cfg, remember);
  }

  function hasLiveConfig() {
    return Boolean(sbClient() && sbClient().isEnabled() && supabaseSchemaReady);
  }

  async function supabaseFetch(path, options = {}) {
    if (!sbClient()) throw new Error('Supabase client not loaded.');
    return sbClient().request(path, options);
  }

  async function verifyBatchLive(classroomId, batchCode, batchPassword) {
    return sbClient().verifyBatchAccess(classroomId, batchCode, batchPassword);
  }

  async function syncLiveClassrooms() {
    if (!sbClient() || !sbClient().isEnabled()) {
      supabaseSchemaReady = false;
      return false;
    }
    try {
      const rows = await sbClient().fetchClassrooms();
      supabaseSchemaReady = true;
      if (Array.isArray(rows) && rows.length) {
        const db = window.iParikshaApp.getDB();
        const prevClassrooms = db.classrooms || [];
        const idMap = {};
        db.classrooms = rows.map((r) => {
          const prev = prevClassrooms.find(
            (p) => p.id === r.id || (p.location === r.location && p.batch_name === r.batch_name)
          );
          if (prev && prev.id !== r.id) idMap[prev.id] = r.id;
          return {
            ...r,
            invite_code: (prev && prev.invite_code) || '',
            batch_password: (prev && prev.batch_password) || ''
          };
        });
        Object.keys(idMap).forEach((oldId) => {
          const newId = idMap[oldId];
          ['accounts', 'assessments', 'resources', 'notices', 'profiles', 'attempts', 'doubt_threads', 'discussion_messages'].forEach((col) => {
            if (Array.isArray(db[col])) {
              db[col].forEach((item) => { if (item && item.classroom_id === oldId) item.classroom_id = newId; });
            }
          });
        });
        const devRemote = await sbClient().fetchDeveloperProfile().catch(() => null);
        if (devRemote) {
          db.developer_profile = {
            full_name: devRemote.full_name,
            headline: devRemote.headline,
            bio: devRemote.bio,
            avatar_url: devRemote.avatar_url || '',
            links: Array.isArray(devRemote.links_json) ? devRemote.links_json : []
          };
        }
        window.iParikshaApp.saveDB(db);
        window.iParikshaApp.populateLocationAndBatchDropdowns();
        return true;
      }
      return true;
    } catch (_) {
      supabaseSchemaReady = false;
      return false;
    }
  }

  function startOAuthLive(provider) {
    if (sbClient()) sbClient().startOAuth(provider);
  }

  async function handleOAuthReturnIfPresent() {
    const errSearch = new URLSearchParams(window.location.search);
    const errHash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const oauthErr = errSearch.get('error_description') || errHash.get('error_description') || errSearch.get('error') || errHash.get('error');
    if (oauthErr) {
      window.history.replaceState(null, '', window.location.pathname);
      setTimeout(() => {
        window.iParikshaApp?.showAuthError?.(oauthErr);
        window.iParikshaApp?.showToast?.(oauthErr);
      }, 200);
      return;
    }
    if (!window.location.hash.includes('access_token=')) return;
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const token = params.get('access_token');
    if (!token || !sbClient()) return;

    try {
      const user = await supabaseFetch('/auth/v1/user', {
        headers: { Authorization: `Bearer ${token}` }
      });
      const profiles = await supabaseFetch(`/rest/v1/profiles?id=eq.${encodeURIComponent(user.id)}&select=*`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const profile = profiles[0];
      window.history.replaceState(null, '', window.location.pathname);

      if (profile && profile.is_banned) {
        window.iParikshaApp?.showAuthError?.('Your account has been restricted by the batch teacher.');
        return;
      }

      const fullName = (profile && profile.full_name) || (user.user_metadata && (user.user_metadata.full_name || user.user_metadata.name)) || user.email || 'Student';
      const emailVal = (profile && profile.email) || user.email || '';

      if (!profile || !profile.classroom_id) {
        window.iParikshaApp?.showBatchJoinAfterLogin({
          provider: (user.app_metadata && user.app_metadata.provider) || 'oauth',
          access_token: token,
          user_id: user.id,
          full_name: fullName,
          email: emailVal
        });
        return;
      }

      const db = window.iParikshaApp.getDB();
      const idx = db.profiles.findIndex((p) => p.id === user.id);
      const merged = { id: user.id, classroom_id: profile.classroom_id, email: emailVal, full_name: fullName, avatar_url: profile.avatar_url || '', role: profile.role, is_banned: false };
      if (idx >= 0) db.profiles[idx] = { ...db.profiles[idx], ...merged };
      else db.profiles.push(merged);
      window.iParikshaApp.saveDB();

      window.iParikshaApp.setSession({
        provider: (user.app_metadata && user.app_metadata.provider) || 'oauth',
        access_token: token,
        user_id: user.id,
        full_name: fullName,
        email: emailVal,
        role: profile.role,
        classroom_id: profile.classroom_id
      });
      window.iParikshaApp.enterWorkspace();
    } catch (err) {
      window.iParikshaApp?.showAuthError?.(err.message || 'OAuth sign-in failed.');
    }
  }

  async function signInAccountFirstLive(email, password) {
    const auth = await supabaseFetch('/auth/v1/token?grant_type=password', {
      method: 'POST',
      body: JSON.stringify({ email, password })
    });
    const token = auth.access_token;
    const userId = auth.user && auth.user.id;
    const metaName = (auth.user && auth.user.user_metadata && auth.user.user_metadata.full_name) || email;
    const profiles = await supabaseFetch(`/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}&select=*`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const profile = profiles[0];
    if (profile && profile.is_banned) {
      throw new Error('Your account has been restricted from this classroom.');
    }

    if (!profile || !profile.classroom_id) {
      return {
        needsBatch: true,
        user: {
          provider: 'email',
          access_token: token,
          user_id: userId,
          full_name: (profile && profile.full_name) || metaName,
          email
        }
      };
    }

    const db = window.iParikshaApp.getDB();
    const idx = db.profiles.findIndex((p) => p.id === userId);
    const merged = { id: userId, classroom_id: profile.classroom_id, email, full_name: profile.full_name, avatar_url: profile.avatar_url || '', role: profile.role, is_banned: false };
    if (idx >= 0) db.profiles[idx] = { ...db.profiles[idx], ...merged };
    else db.profiles.push(merged);
    window.iParikshaApp.saveDB();

    window.iParikshaApp.setSession({
      provider: 'email',
      access_token: token,
      user_id: userId,
      full_name: profile.full_name,
      email,
      role: profile.role,
      classroom_id: profile.classroom_id
    });
    return { needsBatch: false };
  }

  async function signUpAccountFirstLive(fullName, email, password) {
    const signup = await supabaseFetch('/auth/v1/signup', {
      method: 'POST',
      body: JSON.stringify({
        email,
        password,
        data: { full_name: fullName }
      })
    });
    if (!signup.access_token) {
      throw new Error('Account created! Please confirm your email, then Sign In to join your batch.');
    }
    return {
      provider: 'email',
      access_token: signup.access_token,
      user_id: signup.user.id,
      full_name: fullName,
      email
    };
  }

  function mergeClassroomSlice(db, cid, slice) {
    if (!slice) return;
    const replaceByClassroom = (arr, nextRows) => {
      if (!Array.isArray(nextRows)) return arr;
      const kept = (arr || []).filter((x) => x.classroom_id !== cid);
      return [...nextRows, ...kept];
    };
    if (Array.isArray(slice.teachers) && slice.teachers.length) {
      slice.teachers.forEach((rt) => {
        const idx = db.teachers.findIndex((t) => t.id === rt.id);
        if (idx >= 0) db.teachers[idx] = { ...db.teachers[idx], ...rt };
        else db.teachers.push(rt);
      });
    }
    db.assessments = replaceByClassroom(db.assessments, slice.assessments);
    db.resources = replaceByClassroom(db.resources, slice.resources);
    db.notices = replaceByClassroom(db.notices, slice.notices);
    db.profiles = replaceByClassroom(db.profiles, slice.profiles);
    db.attempts = replaceByClassroom(db.attempts, slice.attempts);
    db.doubt_threads = replaceByClassroom(db.doubt_threads, slice.doubt_threads);
    db.discussion_messages = replaceByClassroom(db.discussion_messages, slice.discussion_messages);
  }

  async function syncWorkspaceLive() {
    if (!hasLiveConfig() || !sbClient()) return;
    const app = window.iParikshaApp;
    const session = app.getSession();
    const db = app.getDB();
    if (!session) return;

    try {
      if (session.role === 'master' && session.passcode) {
        const dash = await sbClient().rpc('master_get_dashboard', { p_master_passcode: session.passcode });
        if (dash && Array.isArray(dash.classrooms)) {
          const prev = db.classrooms || [];
          db.classrooms = dash.classrooms.map((c) => {
            const p = prev.find((x) => x.id === c.id);
            return {
              ...c,
              invite_code: c.invite_code || (p && p.invite_code) || '',
              batch_password: (p && p.batch_password) || ''
            };
          });
        }
        if (dash && Array.isArray(dash.teachers)) {
          db.teachers = dash.teachers.map((rt) => {
            const prev = db.teachers.find((t) => t.id === rt.id);
            return { ...rt, passcode: (prev && prev.passcode) || 'LOCKED' };
          });
        }
        if (dash && Array.isArray(dash.assessments)) db.assessments = dash.assessments;
        if (dash && Array.isArray(dash.resources)) db.resources = dash.resources;
        app.saveDB();
        app.populateLocationAndBatchDropdowns();
        app.renderAllViews();
      } else if (session.role === 'teacher' && session.passcode && session.classroom_id) {
        const state = await sbClient().rpc('teacher_get_classroom_state', {
          p_passcode: session.passcode,
          p_classroom_id: session.classroom_id
        });
        mergeClassroomSlice(db, session.classroom_id, state);
        app.saveDB();
        app.renderAllViews();
      } else if (session.role === 'student' && session.access_token && session.classroom_id) {
        const state = await sbClient().rpc(
          'student_get_classroom_state',
          { p_classroom_id: session.classroom_id },
          session.access_token
        );
        mergeClassroomSlice(db, session.classroom_id, state);
        app.saveDB();
        app.renderAllViews();
      }
    } catch (_) {}
  }

  // ------------------------------------------------------------------------
  // Schedule Overlap Guard (IST Time Windows Across All Batches)
  // ------------------------------------------------------------------------
  function toISTIsoFromInput(localInputValue) {
    if (!localInputValue) return new Date().toISOString();
    return `${localInputValue}:00+05:30`;
  }

  function toInputStringFromMs(ms) {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    });
    const parts = {};
    fmt.formatToParts(new Date(ms)).forEach((p) => { parts[p.type] = p.value; });
    const hh = parts.hour === '24' ? '00' : parts.hour;
    return `${parts.year}-${parts.month}-${parts.day}T${hh}:${parts.minute}`;
  }

  function findScheduleConflict(startMs, durationSec, ignoreId = null) {
    const app = window.iParikshaApp;
    const db = app.getDB();
    const endMs = startMs + durationSec * 1000;

    for (const asm of db.assessments) {
      if (ignoreId && asm.id === ignoreId) continue;
      if (!asm.is_published || !asm.scheduled_start) continue;
      const existStart = new Date(asm.scheduled_start).getTime();
      const existEnd = existStart + (asm.duration_sec || 600) * 1000;
      if (Number.isNaN(existStart)) continue;
      if (startMs < existEnd && existStart < endMs) {
        const cls = db.classrooms.find((c) => c.id === asm.classroom_id);
        return { asm, cls, existStart, existEnd };
      }
    }
    return null;
  }

  function computeNextFreeSlot(fromMs, durationSec, ignoreId = null) {
    let candidate = fromMs;
    for (let i = 0; i < 40; i += 1) {
      const conflict = findScheduleConflict(candidate, durationSec, ignoreId);
      if (!conflict) return candidate;
      candidate = conflict.existEnd + 5 * 60 * 1000;
    }
    return candidate;
  }

  function validateScheduleLiveUI() {
    const inp = document.getElementById('adminTestScheduleStart');
    const durInp = document.getElementById('adminTestMinutes');
    const alertEl = document.getElementById('scheduleOverlapAlert');
    if (!inp || !alertEl || !inp.value) return true;

    const startMs = new Date(toISTIsoFromInput(inp.value)).getTime();
    const durationSec = Math.max(5, Number(durInp.value) || 30) * 60;
    const conflict = findScheduleConflict(startMs, durationSec, editingAssessmentId);

    if (conflict) {
      const batchName = conflict.cls ? `${conflict.cls.location} · ${conflict.cls.batch_name}` : 'Another Batch';
      const win = window.iParikshaApp.formatScheduleWindow(conflict.asm.scheduled_start, conflict.asm.duration_sec);
      alertEl.textContent = `Time overlap with ${batchName} ("${conflict.asm.title}": ${win}). Click "Next Free Slot" to auto-schedule without overlap.`;
      alertEl.classList.remove('hidden');
      return false;
    }

    alertEl.classList.add('hidden');
    return true;
  }

  // ------------------------------------------------------------------------
  // Image Optimization for Study Material Upload
  // ------------------------------------------------------------------------
  function compressImageFile(file, onProgress) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (ev) => {
        onProgress(35);
        const img = new Image();
        img.onload = () => {
          const maxWidth = 1600;
          const scale = img.width > maxWidth ? maxWidth / img.width : 1;
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          onProgress(70);

          canvas.toBlob(
            (blob) => {
              if (!blob) {
                reject(new Error('Image optimization failed.'));
                return;
              }
              const kb = Math.round(blob.size / 1024);
              if (kb > MAX_COMPRESSED_FILE_KB) {
                reject(new Error(`Optimized image is ${kb} KB (max ${MAX_COMPRESSED_FILE_KB} KB).`));
                return;
              }
              onProgress(100);
              resolve({ blob, sizeKb: kb, mime: blob.type });
            },
            'image/webp',
            0.82
          );
        };
        img.onerror = () => reject(new Error('Could not decode image file.'));
        img.src = ev.target.result;
      };
      reader.onerror = () => reject(new Error('Could not read selected file.'));
      reader.readAsDataURL(file);
    });
  }

  // ------------------------------------------------------------------------
  // Teacher Admin Studio Rendering
  // ------------------------------------------------------------------------
  function renderAdminPanel() {
    const app = window.iParikshaApp;
    const session = app.getSession();
    const cls = app.getCurrentClassroom();
    if (!session || !cls) return;

    document.getElementById('adminClassroomTag').textContent = `${cls.location} · ${cls.batch_name}`;
    const schedInput = document.getElementById('adminTestScheduleStart');
    if (schedInput && !schedInput.value) {
      const freeMs = computeNextFreeSlot(Date.now() + 10 * 60 * 1000, 30 * 60);
      schedInput.value = toInputStringFromMs(freeMs);
    }

    renderQuestionBuilder();
    renderPublishedTestsTable();
    renderAdminMaterials();
    renderAdminStudentList();
    renderAdminDoubts();
    renderAdminCustomization();
    validateScheduleLiveUI();
  }

  function renderPublishedTestsTable() {
    const app = window.iParikshaApp;
    const db = app.getDB();
    const cls = app.getCurrentClassroom();
    if (!cls) return;

    const list = db.assessments.filter((a) => a.classroom_id === cls.id);
    const tbody = document.getElementById('adminPublishedTestsBody');
    if (!tbody) return;

    tbody.innerHTML = list.map((a) => `
      <tr>
        <td>${app.esc(a.title)}</td>
        <td class="mono-num">${app.esc(a.type.toUpperCase())} · ${a.questions.length} Qs</td>
        <td class="mono-num">${app.esc(app.formatScheduleWindow(a.scheduled_start, a.duration_sec))}</td>
        <td>
          <div class="action-btn-group">
            <button type="button" class="btn btn-secondary btn-sm" data-edit-test="${app.esc(a.id)}">Edit Questions</button>
            <button type="button" class="btn btn-danger btn-sm" data-delete-test="${app.esc(a.id)}">Delete</button>
          </div>
        </td>
      </tr>
    `).join('') || '<tr><td colspan="4">No tests or DPPs published in this batch yet.</td></tr>';

    tbody.querySelectorAll('[data-edit-test]').forEach((btn) => {
      btn.addEventListener('click', () => loadTestIntoEditor(btn.dataset.editTest));
    });

    tbody.querySelectorAll('[data-delete-test]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.deleteTest;
        const session = app.getSession();
        if (hasLiveConfig() && sbClient() && session && session.passcode) {
          await sbClient().rpc('teacher_delete_assessment', { p_passcode: session.passcode, p_assessment_id: id }).catch(() => {});
        }
        db.assessments = db.assessments.filter((a) => a.id !== id);
        if (editingAssessmentId === id) cancelEditTest();
        app.saveDB();
        app.renderAllViews();
        app.showToast('Test removed.');
      });
    });
  }

  function setPaperMode(mode) {
    activePaperMode = mode === 'manual' ? 'manual' : 'pdf_omr';
    document.querySelectorAll('[data-paper-mode]').forEach((t) => {
      const active = t.dataset.paperMode === activePaperMode;
      t.classList.toggle('active', active);
      t.setAttribute('aria-selected', String(active));
    });
    document.getElementById('paperModePdfOmr').classList.toggle('hidden', activePaperMode !== 'pdf_omr');
    document.getElementById('manualQuestionBuilderWrap').classList.toggle('hidden', activePaperMode !== 'manual');
  }

  function parseOmrAnswerKey(raw) {
    const tokens = String(raw || '').toUpperCase().match(/\b(?:\d+\s*[:\-.)]\s*)?([ABCD])\b/g) || [];
    return tokens.map((t) => t.slice(-1));
  }

  function loadTestIntoEditor(assessmentId) {
    const app = window.iParikshaApp;
    const db = app.getDB();
    const asm = db.assessments.find((a) => a.id === assessmentId);
    if (!asm) return;

    editingAssessmentId = asm.id;
    lastPdfUrl = asm.paper_pdf_url || null;
    lastPdfName = asm.paper_pdf_name || null;

    document.getElementById('adminTestTitle').value = asm.title;
    document.getElementById('adminTestSubject').value = asm.subject;
    document.getElementById('adminTestType').value = asm.type;
    document.getElementById('adminTestMinutes').value = String(Math.max(5, Math.round((asm.duration_sec || 1800) / 60)));
    if (asm.scheduled_start) {
      document.getElementById('adminTestScheduleStart').value = toInputStringFromMs(new Date(asm.scheduled_start).getTime());
    }
    document.getElementById('adminTestTargetScope').value = 'current';
    document.getElementById('adminTestTargetScope').disabled = true;

    if (asm.paper_mode === 'pdf_omr') {
      setPaperMode('pdf_omr');
      const letters = ['A', 'B', 'C', 'D'];
      document.getElementById('pdfAnswerKeyInput').value = asm.questions.map((q) => letters[q.correct_index] || 'A').join(', ');
      const urlInp = document.getElementById('pdfPaperUrlInput');
      if (urlInp) {
        urlInp.value = (asm.paper_pdf_url && !asm.paper_pdf_url.startsWith('blob:') && !asm.paper_pdf_url.startsWith('data:'))
          ? asm.paper_pdf_url
          : '';
      }
      document.getElementById('pdfCurrentFileHint').textContent = lastPdfName ? `Current PDF: ${lastPdfName}` : '';
    } else {
      setPaperMode('manual');
      questionDrafts = asm.questions.map((q) => ({
        prompt: q.prompt,
        options: [...q.options],
        correct_index: q.correct_index
      }));
      renderQuestionBuilder();
    }

    document.getElementById('editingTestLabel').textContent = `Editing "${asm.title}" — update questions, answer key, or schedule below`;
    document.getElementById('editingTestBanner').classList.remove('hidden');
    document.getElementById('publishTestSubmitBtn').textContent = 'Save Changes';

    validateScheduleLiveUI();
    document.getElementById('adminPublishTestForm').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function cancelEditTest() {
    editingAssessmentId = null;
    lastPdfUrl = null;
    lastPdfName = null;
    document.getElementById('adminPublishTestForm').reset();
    document.getElementById('adminTestMinutes').value = '30';
    document.getElementById('adminTestTargetScope').disabled = false;
    document.getElementById('editingTestBanner').classList.add('hidden');
    document.getElementById('publishTestSubmitBtn').textContent = 'Publish Test';
    document.getElementById('pdfCurrentFileHint').textContent = '';
    questionDrafts = [createBlankQuestionDraft()];
    const nextMs = computeNextFreeSlot(Date.now() + 10 * 60 * 1000, 30 * 60);
    document.getElementById('adminTestScheduleStart').value = toInputStringFromMs(nextMs);
    renderQuestionBuilder();
    validateScheduleLiveUI();
  }

  function renderQuestionBuilder() {
    const app = window.iParikshaApp;
    const wrap = document.getElementById('questionBuilderRows');
    document.getElementById('qbCount').textContent = String(questionDrafts.length);

    wrap.innerHTML = questionDrafts.map((q, idx) => `
      <div class="qb-card" data-qb-index="${idx}">
        <div class="qb-card-head">
          <strong>Question ${idx + 1}</strong>
          ${questionDrafts.length > 1
            ? `<button type="button" class="btn btn-ghost btn-sm" data-remove-q="${idx}">Remove</button>`
            : ''
          }
        </div>
        <div class="field">
          <label for="qbPrompt-${idx}">Question Prompt</label>
          <input type="text" id="qbPrompt-${idx}" data-qb-field="prompt" value="${app.esc(q.prompt)}" placeholder="Enter question statement...">
        </div>
        <div class="form-row-2">
          ${[0, 1, 2, 3].map((oi) => `
            <div class="field">
              <label for="qbOpt-${idx}-${oi}">Option ${['A', 'B', 'C', 'D'][oi]}</label>
              <input type="text" id="qbOpt-${idx}-${oi}" data-qb-opt="${oi}" value="${app.esc(q.options[oi])}" placeholder="Option ${['A', 'B', 'C', 'D'][oi]}">
            </div>
          `).join('')}
        </div>
        <div class="field">
          <label for="qbCorrect-${idx}">Correct Answer</label>
          <select id="qbCorrect-${idx}" data-qb-field="correct_index">
            ${['Option A', 'Option B', 'Option C', 'Option D'].map((lbl, oi) => `
              <option value="${oi}" ${q.correct_index === oi ? 'selected' : ''}>${lbl}</option>
            `).join('')}
          </select>
        </div>
      </div>
    `).join('');

    wrap.querySelectorAll('.qb-card').forEach((card) => {
      const idx = Number(card.dataset.qbIndex);
      card.querySelector('[data-qb-field="prompt"]').addEventListener('input', (e) => {
        questionDrafts[idx].prompt = e.target.value;
      });
      card.querySelector('[data-qb-field="correct_index"]').addEventListener('change', (e) => {
        questionDrafts[idx].correct_index = Number(e.target.value);
      });
      card.querySelectorAll('[data-qb-opt]').forEach((inp) => {
        inp.addEventListener('input', (e) => {
          questionDrafts[idx].options[Number(e.target.dataset.qbOpt)] = e.target.value;
        });
      });
    });

    wrap.querySelectorAll('[data-remove-q]').forEach((btn) => {
      btn.addEventListener('click', () => {
        questionDrafts.splice(Number(btn.dataset.removeQ), 1);
        renderQuestionBuilder();
      });
    });
  }

  async function handlePublishTest(e) {
    e.preventDefault();
    const app = window.iParikshaApp;
    const db = app.getDB();
    const cls = app.getCurrentClassroom();
    if (!cls) return;

    const title = document.getElementById('adminTestTitle').value.trim();
    const subject = document.getElementById('adminTestSubject').value.trim();
    const type = document.getElementById('adminTestType').value;
    const mins = Math.max(5, Math.min(180, Number(document.getElementById('adminTestMinutes').value) || 30));
    const durationSec = mins * 60;
    const schedVal = document.getElementById('adminTestScheduleStart').value;
    const targetScope = document.getElementById('adminTestTargetScope').value;

    if (!title || !subject || !schedVal) return;

    const baseStartMs = new Date(toISTIsoFromInput(schedVal)).getTime();
    if (findScheduleConflict(baseStartMs, durationSec, editingAssessmentId)) {
      validateScheduleLiveUI();
      app.showToast('Time overlaps with an existing batch test/DPP. Click "Next Free Slot".');
      return;
    }

    let finalQuestions = [];
    let paperPdfUrl = lastPdfUrl;
    let paperPdfName = lastPdfName;

    if (activePaperMode === 'pdf_omr') {
      const letters = parseOmrAnswerKey(document.getElementById('pdfAnswerKeyInput').value);
      if (!letters.length) {
        app.showToast('Enter Answer Key letters (e.g. A, C, B, D) for the PDF paper.');
        return;
      }
      const typedUrl = (document.getElementById('pdfPaperUrlInput')?.value || '').trim();
      const pdfFile = document.getElementById('pdfPaperFile').files[0];
      if (typedUrl) {
        paperPdfUrl = typedUrl;
        paperPdfName = typedUrl.split('?')[0].split('/').pop() || 'question-paper.pdf';
      } else if (pdfFile) {
        paperPdfName = pdfFile.name;
        if (pdfFile.size <= 1572864) {
          paperPdfUrl = await new Promise((resolve) => {
            const r = new FileReader();
            r.onload = (ev) => resolve(ev.target.result);
            r.onerror = () => resolve(URL.createObjectURL(pdfFile));
            r.readAsDataURL(pdfFile);
          });
        } else {
          paperPdfUrl = URL.createObjectURL(pdfFile);
        }
      }
      const mapIdx = { A: 0, B: 1, C: 2, D: 3 };
      finalQuestions = letters.map((ch, idx) => ({
        id: `q-${Date.now()}-${idx}`,
        prompt: `Question ${idx + 1} (see PDF)`,
        options: ['A', 'B', 'C', 'D'],
        correct_index: mapIdx[ch],
        marks: 4,
        negative: 1
      }));
    } else {
      finalQuestions = questionDrafts.map((q, idx) => ({
        id: `q-${Date.now()}-${idx}`,
        prompt: q.prompt.trim(),
        options: q.options.map((o) => o.trim()),
        correct_index: q.correct_index,
        marks: 4,
        negative: 1
      }));
      if (finalQuestions.some((q) => !q.prompt || q.options.some((o) => !o))) {
        app.showToast('Please complete every question prompt and all 4 options.');
        return;
      }
    }

    const session = app.getSession();
    const dbSafePdfUrl = paperPdfUrl && !String(paperPdfUrl).startsWith('blob:') ? paperPdfUrl : '';

    if (editingAssessmentId) {
      if (hasLiveConfig() && sbClient() && session && session.passcode) {
        try {
          await sbClient().rpc('teacher_save_assessment', {
            p_passcode: session.passcode,
            p_id: editingAssessmentId,
            p_classroom_id: cls.id,
            p_title: title,
            p_subject: subject,
            p_type: type,
            p_paper_mode: activePaperMode,
            p_paper_pdf_url: dbSafePdfUrl,
            p_paper_pdf_name: paperPdfName || '',
            p_scheduled_start: new Date(baseStartMs).toISOString(),
            p_duration_sec: durationSec,
            p_questions: finalQuestions
          });
        } catch (err) {
          app.showToast(err.message || 'Could not update test in Supabase.');
          return;
        }
      }
      const existing = db.assessments.find((a) => a.id === editingAssessmentId);
      if (existing) {
        existing.title = title;
        existing.subject = subject;
        existing.type = type;
        existing.paper_mode = activePaperMode;
        existing.scheduled_start = new Date(baseStartMs).toISOString();
        existing.duration_sec = durationSec;
        existing.questions = finalQuestions;
        if (paperPdfUrl) {
          existing.paper_pdf_url = paperPdfUrl;
          existing.paper_pdf_name = paperPdfName;
        }
      }
      app.saveDB();
      cancelEditTest();
      renderAdminPanel();
      app.renderAllViews();
      app.showToast(`Saved changes to "${title}" (${finalQuestions.length} Qs).`);
      return;
    }

    const targets = targetScope === 'all_stagger'
      ? app.getTeacherAllowedClassrooms()
      : [cls];

    let slotCursorMs = baseStartMs;
    for (let idx = 0; idx < targets.length; idx += 1) {
      const targetCls = targets[idx];
      const startMs = idx === 0 ? baseStartMs : computeNextFreeSlot(slotCursorMs, durationSec);
      slotCursorMs = startMs + durationSec * 1000 + 5 * 60 * 1000;
      const isoStart = new Date(startMs).toISOString();
      let asmId = `asm-${Date.now()}-${idx}`;

      if (hasLiveConfig() && sbClient() && session && session.passcode) {
        try {
          const remoteId = await sbClient().rpc('teacher_save_assessment', {
            p_passcode: session.passcode,
            p_id: null,
            p_classroom_id: targetCls.id,
            p_title: title,
            p_subject: subject,
            p_type: type,
            p_paper_mode: activePaperMode,
            p_paper_pdf_url: dbSafePdfUrl,
            p_paper_pdf_name: paperPdfName || '',
            p_scheduled_start: isoStart,
            p_duration_sec: durationSec,
            p_questions: finalQuestions
          });
          if (remoteId) asmId = remoteId;
        } catch (err) {
          app.showToast(err.message || 'Could not publish test to Supabase.');
          return;
        }
      }

      db.assessments.unshift({
        id: asmId,
        classroom_id: targetCls.id,
        title,
        subject,
        type,
        paper_mode: activePaperMode,
        paper_pdf_url: paperPdfUrl,
        paper_pdf_name: paperPdfName,
        scheduled_start: isoStart,
        duration_sec: durationSec,
        is_published: true,
        questions: finalQuestions.map((q) => ({ ...q, id: `${q.id}-${idx}` }))
      });
    }

    app.saveDB();
    cancelEditTest();
    renderAdminPanel();
    app.renderAllViews();
    app.showToast(
      targets.length > 1
        ? `Published "${title}" across ${targets.length} batches in non-overlapping IST slots.`
        : `Published "${title}" (${finalQuestions.length} Qs) to ${cls.batch_name}.`
    );
  }

  // ------------------------------------------------------------------------
  // Study Material Upload, Multi-Batch Push, Rename & Delete
  // ------------------------------------------------------------------------
  function renderAdminMaterials() {
    const app = window.iParikshaApp;
    const db = app.getDB();
    const cls = app.getCurrentClassroom();
    if (!cls) return;

    const items = db.resources.filter((r) => r.classroom_id === cls.id);
    const tbody = document.getElementById('adminMaterialsBody');
    if (!tbody) return;

    tbody.innerHTML = items.map((r) => {
      const isEditing = editingMaterialId === r.id;
      return `
        <tr>
          <td>
            ${isEditing
              ? `<div class="inline-pair">
                   <input type="text" class="inline-edit-input" id="editMatInput-${app.esc(r.id)}" value="${app.esc(r.title)}">
                   <button type="button" class="btn btn-primary btn-sm" data-save-mat="${app.esc(r.id)}">Save</button>
                 </div>`
              : app.esc(r.title)
            }
          </td>
          <td><span class="mono-tag">${app.esc(r.subject)}</span></td>
          <td class="mono-num">${app.esc(r.category ? `${r.category} · ${r.file_size_label}` : r.file_size_label)}</td>
          <td>
            <div class="action-btn-group">
              <button type="button" class="btn btn-secondary btn-sm" data-rename-mat="${app.esc(r.id)}">
                ${isEditing ? 'Cancel' : 'Rename'}
              </button>
              <button type="button" class="btn btn-ghost btn-sm" data-download-note="${app.esc(r.id)}">Download</button>
              <button type="button" class="btn btn-danger btn-sm" data-delete-mat="${app.esc(r.id)}">Delete</button>
            </div>
          </td>
        </tr>
      `;
    }).join('') || '<tr><td colspan="4">No study materials uploaded for this batch yet.</td></tr>';

    app.bindDownloadButtons(tbody);

    tbody.querySelectorAll('[data-rename-mat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.renameMat;
        editingMaterialId = editingMaterialId === id ? null : id;
        renderAdminMaterials();
      });
    });

    tbody.querySelectorAll('[data-save-mat]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.saveMat;
        const inp = document.getElementById(`editMatInput-${id}`);
        const nextTitle = inp ? inp.value.trim() : '';
        if (!nextTitle) return;
        const session = app.getSession();
        if (hasLiveConfig() && sbClient() && session && session.passcode) {
          await sbClient().rpc('teacher_manage_resource', { p_passcode: session.passcode, p_resource_id: id, p_action: 'rename', p_new_title: nextTitle }).catch(() => {});
        }
        const item = db.resources.find((r) => r.id === id);
        if (item) {
          item.title = nextTitle;
          editingMaterialId = null;
          app.saveDB();
          app.renderAllViews();
          app.showToast('Study material renamed.');
        }
      });
    });

    tbody.querySelectorAll('[data-delete-mat]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.deleteMat;
        const session = app.getSession();
        if (hasLiveConfig() && sbClient() && session && session.passcode) {
          await sbClient().rpc('teacher_manage_resource', { p_passcode: session.passcode, p_resource_id: id, p_action: 'delete' }).catch(() => {});
        }
        db.resources = db.resources.filter((r) => r.id !== id);
        app.saveDB();
        app.renderAllViews();
        app.showToast('Study material removed.');
      });
    });
  }

  async function handleUploadNote(e) {
    e.preventDefault();
    const app = window.iParikshaApp;
    const db = app.getDB();
    const cls = app.getCurrentClassroom();
    if (!cls) return;

    const title = document.getElementById('adminNoteTitle').value.trim();
    const subject = document.getElementById('adminNoteSubject').value.trim();
    const category = document.getElementById('adminNoteCategory').value;
    const scope = document.getElementById('adminNoteTargetScope').value;
    const summaryInput = document.getElementById('adminNoteSummary').value.trim();
    const downloadUrl = (document.getElementById('adminNoteDownloadUrl')?.value || '').trim();
    const fileInput = document.getElementById('adminNoteFile');
    const file = fileInput.files && fileInput.files[0];

    const progWrap = document.getElementById('uploadProgressWrap');
    const progBar = document.getElementById('uploadProgressBar');

    let sizeLabel = downloadUrl
      ? (category === 'Android App (APK)' || downloadUrl.toLowerCase().includes('.apk') ? 'APK · Link' : 'Link')
      : 'TEXT · 12 KB';
    let blobUrl = null;
    let fileName = null;

    if (file) {
      progWrap.classList.remove('hidden');
      progBar.style.width = '15%';
      try {
        if (file.type.startsWith('image/')) {
          const compressed = await compressImageFile(file, (pct) => {
            progBar.style.width = `${pct}%`;
          });
          sizeLabel = `IMAGE · ${compressed.sizeKb} KB`;
          blobUrl = URL.createObjectURL(compressed.blob);
          fileName = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.webp`;
        } else if (file.name.toLowerCase().endsWith('.apk') || file.type === 'application/vnd.android.package-archive') {
          progBar.style.width = '100%';
          const mb = file.size / (1024 * 1024);
          sizeLabel = mb >= 1 ? `APK · ${mb.toFixed(1)} MB` : `APK · ${Math.max(1, Math.round(file.size / 1024))} KB`;
          blobUrl = URL.createObjectURL(file);
          fileName = file.name;
        } else {
          progBar.style.width = '100%';
          const kb = Math.max(1, Math.round(file.size / 1024));
          sizeLabel = `PDF · ${kb} KB`;
          blobUrl = URL.createObjectURL(file);
          fileName = file.name;
        }
      } catch (err) {
        progWrap.classList.add('hidden');
        app.showToast(err.message);
        return;
      }
    } else if (downloadUrl && !fileName) {
      const urlPart = downloadUrl.split('?')[0].split('/').pop();
      if (urlPart && urlPart.includes('.')) fileName = urlPart;
    }

    const session = app.getSession();
    const targets = scope === 'all' ? app.getTeacherAllowedClassrooms() : [cls];
    for (let idx = 0; idx < targets.length; idx += 1) {
      const targetCls = targets[idx];
      let resId = `res-${Date.now()}-${idx}`;
      const summary = summaryInput || `Uploaded by teacher for ${targetCls.batch_name}.`;
      if (hasLiveConfig() && sbClient() && session && session.passcode) {
        try {
          const remoteId = await sbClient().rpc('teacher_add_resource', {
            p_passcode: session.passcode,
            p_classroom_id: targetCls.id,
            p_title: title,
            p_subject: subject,
            p_category: category,
            p_file_size_label: sizeLabel,
            p_summary_text: summary,
            p_download_url: downloadUrl || '',
            p_file_name: fileName || ''
          });
          if (remoteId) resId = remoteId;
        } catch (_) {}
      }
      db.resources.unshift({
        id: resId,
        classroom_id: targetCls.id,
        title,
        subject,
        category,
        file_size_label: sizeLabel,
        blob_url: blobUrl,
        download_url: downloadUrl || '',
        file_name: fileName,
        summary_text: summary
      });
    }

    app.saveDB();
    document.getElementById('adminUploadNoteForm').reset();
    setTimeout(() => {
      progWrap.classList.add('hidden');
      progBar.style.width = '0%';
    }, 600);
    app.renderAllViews();
    app.showToast(
      targets.length > 1
        ? `Pushed "${title}" to all ${targets.length} batches.`
        : `Uploaded "${title}" (${category}).`
    );
  }

  async function handlePostNotice(e) {
    e.preventDefault();
    const app = window.iParikshaApp;
    const db = app.getDB();
    const session = app.getSession();
    const cls = app.getCurrentClassroom();
    if (!cls) return;

    const title = document.getElementById('adminNoticeTitle').value.trim();
    const body = document.getElementById('adminNoticeBody').value.trim();
    const scope = document.getElementById('adminNoticeTargetScope').value;
    const isPinned = document.getElementById('adminNoticePinned').checked;
    if (!title || !body) return;

    const targets = scope === 'all' ? app.getTeacherAllowedClassrooms() : [cls];
    for (let idx = 0; idx < targets.length; idx += 1) {
      const targetCls = targets[idx];
      let noticeId = `not-${Date.now()}-${idx}`;
      if (hasLiveConfig() && sbClient() && session && session.passcode) {
        try {
          const remoteId = await sbClient().rpc('teacher_post_notice', {
            p_passcode: session.passcode,
            p_classroom_id: targetCls.id,
            p_title: title,
            p_body: body,
            p_is_pinned: isPinned
          });
          if (remoteId) noticeId = remoteId;
        } catch (_) {}
      }
      if (isPinned) {
        db.notices.forEach((n) => {
          if (n.classroom_id === targetCls.id) n.is_pinned = false;
        });
      }
      db.notices.unshift({
        id: noticeId,
        classroom_id: targetCls.id,
        title,
        body,
        is_pinned: isPinned,
        created_at: new Date().toISOString()
      });
    }

    app.saveDB();
    document.getElementById('adminPostNoticeForm').reset();
    app.renderAllViews();
    app.showToast(targets.length > 1 ? `Published notice to all ${targets.length} batches.` : 'Classroom notice published.');
  }

  // ------------------------------------------------------------------------
  // Student List
  // ------------------------------------------------------------------------
  function renderAdminStudentList() {
    const app = window.iParikshaApp;
    const db = app.getDB();
    const cls = app.getCurrentClassroom();
    if (!cls) return;

    const query = (document.getElementById('adminStudentSearch').value || '').trim().toLowerCase();
    const allStudents = db.profiles.filter((p) => p.classroom_id === cls.id && p.role === 'student');
    document.getElementById('adminStudentCount').textContent = String(allStudents.length);

    const filtered = allStudents.filter((st) =>
      !query ||
      st.full_name.toLowerCase().includes(query) ||
      (st.email || '').toLowerCase().includes(query)
    );

    const tbody = document.getElementById('adminRosterBody');
    tbody.innerHTML = filtered.map((st) => {
      const stAttempts = db.attempts.filter((a) => a.classroom_id === cls.id && a.student_id === st.id);
      const scoreSum = stAttempts.reduce((acc, a) => acc + (a.score || 0), 0);
      const maxSum = stAttempts.reduce((acc, a) => acc + (a.max_score || 0), 0);
      const avgPct = maxSum > 0 ? `${Math.max(0, Math.round((scoreSum / maxSum) * 100))}%` : '--';
      const isEditing = editingStudentId === st.id;

      return `
        <tr>
          <td>
            ${isEditing
              ? `<div class="inline-pair">
                   <input type="text" class="inline-edit-input" id="editStuInput-${app.esc(st.id)}" value="${app.esc(st.full_name)}">
                   <button type="button" class="btn btn-primary btn-sm" data-save-student="${app.esc(st.id)}">Save</button>
                 </div>`
              : `<div>${app.esc(st.full_name)}</div>
                 <div class="field-hint">${app.esc(st.email || '')}</div>`
            }
          </td>
          <td class="mono-num">${stAttempts.length} / ${avgPct}</td>
          <td>
            <span class="badge ${st.is_banned ? 'badge-urgent' : 'badge-open'}">
              ${st.is_banned ? 'RESTRICTED' : 'ACTIVE'}
            </span>
          </td>
          <td>
            <div class="action-btn-group">
              <button type="button" class="btn btn-secondary btn-sm" data-rename-student="${app.esc(st.id)}">
                ${isEditing ? 'Cancel' : 'Rename'}
              </button>
              <button type="button" class="btn ${st.is_banned ? 'btn-secondary' : 'btn-ghost'} btn-sm" data-ban-student="${app.esc(st.id)}">
                ${st.is_banned ? 'Restore' : 'Restrict'}
              </button>
              <button type="button" class="btn btn-danger btn-sm" data-remove-student="${app.esc(st.id)}">Remove</button>
            </div>
          </td>
        </tr>
      `;
    }).join('') || '<tr><td colspan="4">No students match this filter in the batch.</td></tr>';

    tbody.querySelectorAll('[data-rename-student]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.renameStudent;
        editingStudentId = editingStudentId === id ? null : id;
        renderAdminStudentList();
      });
    });

    tbody.querySelectorAll('[data-save-student]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.saveStudent;
        const session = app.getSession();
        const inp = document.getElementById(`editStuInput-${id}`);
        const newName = inp ? inp.value.trim() : '';
        if (!newName) return;

        if (hasLiveConfig() && sbClient() && session && session.passcode) {
          await sbClient().rpc('teacher_moderate_student', { p_passcode: session.passcode, p_student_id: id, p_full_name: newName }).catch(() => {});
        }
        const profile = db.profiles.find((p) => p.id === id);
        if (profile) profile.full_name = newName;
        const account = db.accounts.find((a) => a.id === id);
        if (account) account.full_name = newName;

        editingStudentId = null;
        app.saveDB();
        app.renderAllViews();
        app.showToast(`Student renamed to "${newName}".`);
      });
    });

    tbody.querySelectorAll('[data-ban-student]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const st = db.profiles.find((p) => p.id === btn.dataset.banStudent);
        if (!st) return;
        st.is_banned = !st.is_banned;
        const session = app.getSession();
        if (hasLiveConfig() && sbClient() && session && session.passcode) {
          await sbClient().rpc('teacher_moderate_student', { p_passcode: session.passcode, p_student_id: st.id, p_is_banned: st.is_banned }).catch(() => {});
        }
        app.saveDB();
        renderAdminStudentList();
        app.showToast(`${st.full_name} is now ${st.is_banned ? 'restricted' : 'active'}.`);
      });
    });

    tbody.querySelectorAll('[data-remove-student]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.removeStudent;
        const session = app.getSession();
        if (hasLiveConfig() && sbClient() && session && session.passcode) {
          await sbClient().rpc('teacher_moderate_student', { p_passcode: session.passcode, p_student_id: id, p_remove: true }).catch(() => {});
        }
        db.profiles = db.profiles.filter((p) => p.id !== id);
        db.accounts = db.accounts.filter((a) => a.id !== id);
        app.saveDB();
        app.renderAllViews();
        app.showToast('Student removed from batch.');
      });
    });
  }

  function handleAddStudent(e) {
    e.preventDefault();
    const app = window.iParikshaApp;
    const db = app.getDB();
    const cls = app.getCurrentClassroom();
    if (!cls) return;

    const fullName = document.getElementById('addStudentName').value.trim();
    const email = document.getElementById('addStudentEmail').value.trim().toLowerCase();
    const pass = document.getElementById('addStudentPass').value.trim() || 'student123';

    if (!fullName || !email) return;
    if (db.accounts.some((a) => a.email === email && a.classroom_id === cls.id)) {
      app.showToast('A student with this email is already in this batch.');
      return;
    }

    const newId = `stu-${Date.now()}`;
    db.accounts.push({
      id: newId,
      email,
      password: pass,
      full_name: fullName,
      role: 'student',
      classroom_id: cls.id,
      provider: 'email'
    });
    db.profiles.push({
      id: newId,
      classroom_id: cls.id,
      email,
      full_name: fullName,
      role: 'student',
      is_banned: false
    });

    app.saveDB();
    document.getElementById('adminAddStudentForm').reset();
    app.renderAllViews();
    app.showToast(`Added student "${fullName}" to ${cls.batch_name}.`);
  }

  // ------------------------------------------------------------------------
  // Doubt Inbox & Customize
  // ------------------------------------------------------------------------
  function renderAdminDoubts() {
    const app = window.iParikshaApp;
    const db = app.getDB();
    const session = app.getSession();
    const cls = app.getCurrentClassroom();
    if (!cls) return;

    const threads = db.doubt_threads.filter((t) => t.classroom_id === cls.id);
    const wrap = document.getElementById('adminDoubtsContainer');

    wrap.innerHTML = threads.map((t) => {
      const stuEmail = app.resolveStudentEmail(t);
      const lastTeacherMsg = [...t.messages].reverse().find((m) => m.role === 'teacher' || m.role === 'master');
      const mailHref = stuEmail
        ? app.buildMailtoUrl(
            stuEmail,
            `[iPariksha Reply] ${t.subject}`,
            lastTeacherMsg ? `${session.full_name}: ${lastTeacherMsg.body}` : `Hi ${t.student_name},\n\n`
          )
        : '';
      return `
      <article class="doubt-card">
        <div class="doubt-card-head">
          <div>
            <span class="doubt-card-title">${app.esc(t.subject)}</span>
            <span class="field-hint"> · Student: ${app.esc(t.student_name)}${stuEmail ? ` (${app.esc(stuEmail)})` : ''}</span>
          </div>
          <div class="inline-pair">
            ${mailHref ? `<a href="${app.esc(mailHref)}" target="_blank" rel="noopener" class="btn btn-ghost btn-sm" title="Reply via email app">Email Student</a>` : ''}
            <span class="badge ${t.status === 'resolved' ? 'badge-open' : 'badge-urgent'}">${app.esc(t.status)}</span>
            <button type="button" class="btn btn-ghost btn-sm" data-toggle-doubt="${app.esc(t.id)}">
              ${t.status === 'resolved' ? 'Reopen' : 'Mark Resolved'}
            </button>
          </div>
        </div>
        <div class="doubt-msgs">
          ${t.messages.map((m) => `
            <div class="doubt-bubble ${m.role === 'teacher' || m.role === 'master' ? 'from-teacher' : ''}">
              <strong>${app.esc(m.sender_name)}:</strong> ${app.esc(m.body)}
            </div>
          `).join('')}
        </div>
        <form class="doubt-reply-inline" data-admin-reply="${app.esc(t.id)}">
          <input type="text" placeholder="Write teacher reply..." required>
          <button type="submit" class="btn btn-primary btn-sm">Reply &amp; Email</button>
        </form>
      </article>
    `;
    }).join('') || '<p class="field-hint">No student doubts in this batch yet.</p>';

    wrap.querySelectorAll('[data-toggle-doubt]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const thread = db.doubt_threads.find((t) => t.id === btn.dataset.toggleDoubt);
        if (!thread) return;
        if (hasLiveConfig() && sbClient() && session && session.passcode) {
          await sbClient().rpc('teacher_toggle_doubt', { p_passcode: session.passcode, p_thread_id: thread.id }).catch(() => {});
        }
        thread.status = thread.status === 'resolved' ? 'open' : 'resolved';
        app.saveDB();
        renderAdminDoubts();
        app.renderAllViews();
      });
    });

    wrap.querySelectorAll('[data-admin-reply]').forEach((form) => {
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const input = form.querySelector('input');
        const body = input.value.trim();
        if (!body) return;
        const thread = db.doubt_threads.find((t) => t.id === form.dataset.adminReply);
        if (!thread) return;
        if (hasLiveConfig() && sbClient() && session && session.passcode) {
          await sbClient().rpc('teacher_reply_doubt', { p_passcode: session.passcode, p_thread_id: thread.id, p_body: body }).catch(() => {});
        }
        thread.messages.push({
          sender_id: session.user_id,
          sender_name: session.full_name,
          role: session.role,
          body,
          created_at: new Date().toISOString()
        });
        app.saveDB();
        renderAdminDoubts();
        app.renderAllViews();

        const stuEmail = app.resolveStudentEmail(thread);
        const teacherRec = db.teachers.find((t) => t.id === session.user_id);
        const teacherEmail = session.email || (teacherRec && teacherRec.email) || '';
        if (stuEmail) {
          const sent = await app.sendDoubtEmailNotification({
            direction: 'teacher_to_student',
            toEmail: stuEmail,
            replyToEmail: teacherEmail,
            senderName: session.full_name,
            recipientName: thread.student_name,
            batchLabel: `${cls.location} · ${cls.batch_name}`,
            subject: thread.subject,
            body
          });
          app.showToast(sent.ok ? `Reply posted & emailed to ${stuEmail}.` : `Reply posted to ${thread.student_name}.`);
        } else {
          app.showToast('Teacher reply posted.');
        }
      });
    });
  }

  function renderAdminCustomization() {
    const app = window.iParikshaApp;
    const db = app.getDB();
    const session = app.getSession();
    const cls = app.getCurrentClassroom();
    if (!cls || !session) return;

    const settings = db.settings || { brand_tag: '', theme_preset: 'cobalt' };
    document.getElementById('custBrandTag').value = settings.brand_tag || '';
    document.getElementById('custBatchLocation').value = cls.location || '';
    document.getElementById('custBatchName').value = cls.batch_name || '';
    document.getElementById('custThemeSelect').value = settings.theme_preset || 'cobalt';

    document.getElementById('adminBatchCodeInput').value = cls.invite_code || '';
    document.getElementById('adminBatchPasswordInput').value = cls.batch_password || '';
    document.getElementById('adminCooldownInput').value = cls.chat_cooldown_sec;
    document.getElementById('adminForceChatOpen').checked = Boolean(cls.force_chat_open);
  }

  async function handleSaveCustomization(e) {
    e.preventDefault();
    const app = window.iParikshaApp;
    const db = app.getDB();
    const session = app.getSession();
    const cls = app.getCurrentClassroom();
    if (!cls || !session) return;

    const brandTag = document.getElementById('custBrandTag').value.trim();
    const loc = document.getElementById('custBatchLocation').value.trim();
    const batchName = document.getElementById('custBatchName').value.trim();
    const theme = document.getElementById('custThemeSelect').value;

    if (!loc || !batchName) {
      app.showToast('Center location and batch name are required.');
      return;
    }

    if (hasLiveConfig() && sbClient() && session.passcode) {
      await sbClient().rpc('teacher_update_classroom', {
        p_passcode: session.passcode,
        p_classroom_id: cls.id,
        p_location: loc,
        p_batch_name: batchName,
        p_brand_tag: brandTag,
        p_theme_preset: theme,
        p_cooldown: cls.chat_cooldown_sec,
        p_force_chat_open: Boolean(cls.force_chat_open)
      }).catch(() => {});
    }

    db.settings = { ...(db.settings || {}), brand_tag: brandTag, theme_preset: theme };
    cls.location = loc;
    cls.batch_name = batchName;

    app.saveDB();
    app.populateLocationAndBatchDropdowns();
    app.renderAllViews();
    app.showToast('Batch settings saved.');
  }

  // ------------------------------------------------------------------------
  // MASTER ADMIN CONTROL PANEL (Add/Remove Teachers, Batches, Global Schedule)
  // ------------------------------------------------------------------------
  function renderMasterPanel() {
    const app = window.iParikshaApp;
    const db = app.getDB();
    const session = app.getSession();
    if (!session || session.role !== 'master') return;

    // Teacher batch scope dropdown
    const scopeSel = document.getElementById('masterTeacherScope');
    scopeSel.innerHTML = `<option value="all">All Batches</option>` + db.classrooms
      .map((c) => `<option value="${app.esc(c.id)}">${app.esc(c.location)} · ${app.esc(c.batch_name)}</option>`)
      .join('');

    // Teachers table
    const tBody = document.getElementById('masterTeachersBody');
    tBody.innerHTML = db.teachers.map((t) => {
      const scopeText = t.allowed_classroom_ids === 'all'
        ? 'All Batches'
        : t.allowed_classroom_ids
            .map((cid) => {
              const c = db.classrooms.find((x) => x.id === cid);
              return c ? `${c.location} · ${c.batch_name}` : cid;
            })
            .join(', ');
      return `
        <tr>
          <td>
            <div>${app.esc(t.full_name)}</div>
            <div class="field-hint">${app.esc(t.email || '')}</div>
          </td>
          <td class="mono-num">${app.esc(t.passcode)}</td>
          <td>${app.esc(scopeText)}</td>
          <td>
            <button type="button" class="btn btn-danger btn-sm" data-remove-teacher="${app.esc(t.id)}">Remove</button>
          </td>
        </tr>
      `;
    }).join('') || '<tr><td colspan="4">No teachers configured yet.</td></tr>';

    tBody.querySelectorAll('[data-remove-teacher]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.removeTeacher;
        if (hasLiveConfig() && sbClient() && session && session.passcode) {
          await sbClient().rpc('master_delete_teacher', { p_master_passcode: session.passcode, p_teacher_id: id }).catch(() => {});
        }
        db.teachers = db.teachers.filter((t) => t.id !== id);
        app.saveDB();
        renderMasterPanel();
        app.showToast('Teacher removed.');
      });
    });

    // Batches table
    const bBody = document.getElementById('masterBatchesBody');
    bBody.innerHTML = db.classrooms.map((c) => `
      <tr>
        <td>${app.esc(c.location)} · ${app.esc(c.batch_name)}</td>
        <td class="mono-num">${c.invite_code ? `${app.esc(c.invite_code)} / ${c.batch_password ? app.esc(c.batch_password) : 'Protected'}` : 'Protected'}</td>
        <td>
          <div class="action-btn-group">
            <button type="button" class="btn btn-danger btn-sm" data-delete-batch="${app.esc(c.id)}" ${db.classrooms.length <= 1 ? 'disabled' : ''}>Delete</button>
          </div>
        </td>
      </tr>
    `).join('');

    bBody.querySelectorAll('[data-delete-batch]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (db.classrooms.length <= 1) return;
        const cid = btn.dataset.deleteBatch;
        if (hasLiveConfig() && sbClient() && session && session.passcode) {
          try {
            await sbClient().rpc('master_delete_classroom', { p_master_passcode: session.passcode, p_classroom_id: cid });
          } catch (err) {
            app.showToast(err.message || 'Could not delete batch in Supabase.');
            return;
          }
        }
        db.classrooms = db.classrooms.filter((c) => c.id !== cid);
        if (session.classroom_id === cid) {
          session.classroom_id = db.classrooms[0].id;
          app.setSession(session);
        }
        app.saveDB();
        app.populateLocationAndBatchDropdowns();
        app.renderAllViews();
        app.showToast('Batch deleted.');
      });
    });

    // Global Schedule table
    const sBody = document.getElementById('masterScheduleBody');
    const sortedAsms = [...db.assessments]
      .filter((a) => a.is_published)
      .sort((a, b) => new Date(a.scheduled_start || 0) - new Date(b.scheduled_start || 0));

    sBody.innerHTML = sortedAsms.map((a) => {
      const c = db.classrooms.find((x) => x.id === a.classroom_id);
      return `
        <tr>
          <td>${c ? app.esc(`${c.location} · ${c.batch_name}`) : 'Batch'}</td>
          <td>${app.esc(a.title)}</td>
          <td class="mono-num">${app.esc(app.formatScheduleWindow(a.scheduled_start, a.duration_sec))}</td>
          <td><button type="button" class="btn btn-danger btn-sm" data-delete-asm="${app.esc(a.id)}">Remove</button></td>
        </tr>
      `;
    }).join('') || '<tr><td colspan="4">No scheduled tests or DPPs.</td></tr>';

    sBody.querySelectorAll('[data-delete-asm]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const asmId = btn.dataset.deleteAsm;
        if (hasLiveConfig() && sbClient() && session && session.passcode) {
          await sbClient().rpc('teacher_delete_assessment', { p_passcode: session.passcode, p_assessment_id: asmId }).catch(() => {});
        }
        db.assessments = db.assessments.filter((a) => a.id !== asmId);
        app.saveDB();
        app.renderAllViews();
        app.showToast('Scheduled test removed.');
      });
    });

    document.getElementById('masterNewPasscode').value = (db.settings && db.settings.master_passcode) || 'MASTER-2026';

    // Populate Know Your Developer Editor
    const dev = db.developer_profile || { full_name: 'Ankit', headline: '', bio: '', avatar_url: '', links: [] };
    pendingDevAvatarUrl = null;
    document.getElementById('devNameInput').value = dev.full_name || '';
    document.getElementById('devHeadlineInput').value = dev.headline || '';
    document.getElementById('devBioInput').value = dev.bio || '';
    document.getElementById('devLinksInput').value = (dev.links || []).map((l) => `${l.label} | ${l.url}`).join('\n');
    document.getElementById('devEditorAvatarPreview').src = dev.avatar_url || 'images/default-avatar.svg';
    document.getElementById('devPfpCompressionNote').textContent = '';

    // Student Apps (APK) Manager inside Master Control
    const apkScopeSel = document.getElementById('masterApkScope');
    if (apkScopeSel) {
      apkScopeSel.innerHTML = `<option value="all">All Batches</option>` + db.classrooms
        .map((c) => `<option value="${app.esc(c.id)}">${app.esc(c.location)} · ${app.esc(c.batch_name)}</option>`)
        .join('');
    }
    const apkBody = document.getElementById('masterApkBody');
    if (apkBody) {
      const apkItems = db.resources.filter(
        (r) => r.category === 'Android App (APK)' || (r.file_name && r.file_name.toLowerCase().endsWith('.apk'))
      );
      const grouped = [];
      const seenKey = new Set();
      apkItems.forEach((r) => {
        const key = `${r.title}::${r.download_url || r.file_name || r.id}`;
        if (!seenKey.has(key)) {
          seenKey.add(key);
          grouped.push(r);
        }
      });

      apkBody.innerHTML = grouped.map((r) => `
        <tr>
          <td>${app.esc(r.title)} <span class="mono-tag">${app.esc(r.subject)}</span></td>
          <td class="mono-num">${app.esc(r.download_url || r.file_name || r.file_size_label)}</td>
          <td>
            <div class="action-btn-group">
              <button type="button" class="btn btn-secondary btn-sm" data-download-note="${app.esc(r.id)}">Download</button>
              <button type="button" class="btn btn-danger btn-sm" data-delete-apk="${app.esc(r.title)}">Remove</button>
            </div>
          </td>
        </tr>
      `).join('') || '<tr><td colspan="3">No student APK apps hosted yet.</td></tr>';

      app.bindDownloadButtons(apkBody);
      apkBody.querySelectorAll('[data-delete-apk]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const t = btn.dataset.deleteApk;
          const matching = db.resources.filter(
            (r) => r.title === t && (r.category === 'Android App (APK)' || (r.file_name && r.file_name.toLowerCase().endsWith('.apk')))
          );
          if (hasLiveConfig() && sbClient() && session && session.passcode) {
            for (const m of matching) {
              await sbClient().rpc('teacher_manage_resource', { p_passcode: session.passcode, p_resource_id: m.id, p_action: 'delete' }).catch(() => {});
            }
          }
          db.resources = db.resources.filter(
            (r) => !(r.title === t && (r.category === 'Android App (APK)' || (r.file_name && r.file_name.toLowerCase().endsWith('.apk'))))
          );
          app.saveDB();
          app.renderAllViews();
          app.showToast('APK removed from Study Material.');
        });
      });
    }
  }

  // ------------------------------------------------------------------------
  // Bind Events
  // ------------------------------------------------------------------------
  function bindAdminEvents() {
    const app = window.iParikshaApp;

    document.querySelectorAll('[data-admin-tab]').forEach((tab) => {
      tab.addEventListener('click', () => {
        activeAdminTab = tab.dataset.adminTab;
        document.querySelectorAll('[data-admin-tab]').forEach((t) => {
          const active = t === tab;
          t.classList.toggle('active', active);
          t.setAttribute('aria-selected', String(active));
        });
        document.querySelectorAll('.admin-panel').forEach((p) => {
          p.classList.toggle('hidden', p.id !== `admin-panel-${activeAdminTab}`);
        });
      });
    });

    // Paper mode tabs: PDF + Interactive OMR vs Manual Questions
    document.querySelectorAll('[data-paper-mode]').forEach((btn) => {
      btn.addEventListener('click', () => setPaperMode(btn.dataset.paperMode));
    });
    setPaperMode('pdf_omr');

    document.getElementById('cancelEditTestBtn').addEventListener('click', cancelEditTest);

    document.getElementById('adminTestScheduleStart').addEventListener('change', validateScheduleLiveUI);
    document.getElementById('adminTestMinutes').addEventListener('input', validateScheduleLiveUI);
    document.getElementById('useNextFreeSlotBtn').addEventListener('click', () => {
      const durSec = Math.max(5, Number(document.getElementById('adminTestMinutes').value) || 30) * 60;
      const curVal = document.getElementById('adminTestScheduleStart').value;
      const baseMs = curVal ? new Date(toISTIsoFromInput(curVal)).getTime() : Date.now() + 10 * 60 * 1000;
      const freeMs = computeNextFreeSlot(baseMs, durSec, editingAssessmentId);
      document.getElementById('adminTestScheduleStart').value = toInputStringFromMs(freeMs);
      validateScheduleLiveUI();
      app.showToast('Selected next non-overlapping IST slot.');
    });

    document.getElementById('addQuestionRowBtn').addEventListener('click', () => {
      questionDrafts.push(createBlankQuestionDraft());
      renderQuestionBuilder();
    });

    document.getElementById('adminPublishTestForm').addEventListener('submit', handlePublishTest);
    document.getElementById('adminUploadNoteForm').addEventListener('submit', handleUploadNote);
    document.getElementById('adminPostNoticeForm').addEventListener('submit', handlePostNotice);
    document.getElementById('adminStudentSearch').addEventListener('input', renderAdminStudentList);
    document.getElementById('adminAddStudentForm').addEventListener('submit', handleAddStudent);
    document.getElementById('adminCustomizeForm').addEventListener('submit', handleSaveCustomization);

    document.getElementById('adminBatchCredsForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const cls = app.getCurrentClassroom();
      const session = app.getSession();
      if (!cls) return;
      const newCode = document.getElementById('adminBatchCodeInput').value.trim().toUpperCase();
      const newPass = document.getElementById('adminBatchPasswordInput').value.trim();
      if (!newCode || newPass.length < 4) {
        app.showToast('Batch code and a password of at least 4 characters are required.');
        return;
      }
      if (hasLiveConfig() && sbClient() && session && session.passcode) {
        try {
          await sbClient().rpc('teacher_update_classroom', {
            p_passcode: session.passcode,
            p_classroom_id: cls.id,
            p_location: cls.location,
            p_batch_name: cls.batch_name,
            p_brand_tag: cls.brand_tag || '',
            p_theme_preset: cls.theme_preset || 'cobalt',
            p_cooldown: cls.chat_cooldown_sec,
            p_force_chat_open: Boolean(cls.force_chat_open),
            p_new_code: newCode,
            p_new_password: newPass
          });
        } catch (err) {
          app.showToast(err.message || 'Could not update batch access.');
          return;
        }
      }
      cls.invite_code = newCode;
      cls.batch_password = newPass;
      app.saveDB();
      app.populateLocationAndBatchDropdowns();
      app.showToast(`Updated batch access for ${cls.batch_name}.`);
    });

    document.getElementById('saveCooldownBtn').addEventListener('click', async () => {
      const cls = app.getCurrentClassroom();
      const session = app.getSession();
      if (!cls) return;
      const val = Math.max(5, Math.min(600, Number(document.getElementById('adminCooldownInput').value) || 60));
      if (hasLiveConfig() && sbClient() && session && session.passcode) {
        await sbClient().rpc('teacher_update_classroom', {
          p_passcode: session.passcode, p_classroom_id: cls.id, p_location: cls.location, p_batch_name: cls.batch_name,
          p_brand_tag: cls.brand_tag || '', p_theme_preset: cls.theme_preset || 'cobalt', p_cooldown: val, p_force_chat_open: Boolean(cls.force_chat_open)
        }).catch(() => {});
      }
      cls.chat_cooldown_sec = val;
      app.saveDB();
      app.renderAllViews();
      app.showToast(`Chat cooldown set to ${val}s.`);
    });

    document.getElementById('adminForceChatOpen').addEventListener('change', async (e) => {
      const cls = app.getCurrentClassroom();
      const session = app.getSession();
      if (!cls) return;
      cls.force_chat_open = e.target.checked;
      if (hasLiveConfig() && sbClient() && session && session.passcode) {
        await sbClient().rpc('teacher_update_classroom', {
          p_passcode: session.passcode, p_classroom_id: cls.id, p_location: cls.location, p_batch_name: cls.batch_name,
          p_brand_tag: cls.brand_tag || '', p_theme_preset: cls.theme_preset || 'cobalt', p_cooldown: cls.chat_cooldown_sec, p_force_chat_open: cls.force_chat_open
        }).catch(() => {});
      }
      app.saveDB();
      app.renderAllViews();
      app.showToast(cls.force_chat_open ? 'Discussion room opened for this batch.' : 'Discussion room set to scheduled IST hours.');
    });

    document.getElementById('adminWipeChatBtn').addEventListener('click', async () => {
      const db = app.getDB();
      const session = app.getSession();
      const cls = app.getCurrentClassroom();
      if (!cls) return;
      if (hasLiveConfig() && sbClient() && session && session.passcode) {
        await sbClient().rpc('teacher_post_chat', { p_passcode: session.passcode, p_classroom_id: cls.id, p_body: '', p_wipe: true }).catch(() => {});
      }
      db.discussion_messages = db.discussion_messages.filter((m) => m.classroom_id !== cls.id);
      app.saveDB();
      app.renderAllViews();
      app.showToast(`Cleared public chat for ${cls.batch_name}.`);
    });

    // Master Admin Listeners
    document.getElementById('masterAddTeacherForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const db = app.getDB();
      const session = app.getSession();
      const name = document.getElementById('masterTeacherName').value.trim();
      const passcode = document.getElementById('masterTeacherPasscode').value.trim().toUpperCase();
      const email = document.getElementById('masterTeacherEmail').value.trim().toLowerCase();
      const scope = document.getElementById('masterTeacherScope').value;

      if (!name || passcode.length < 4) {
        app.showToast('Teacher name and unique passcode (min 4 chars) are required.');
        return;
      }
      if (db.teachers.some((t) => t.passcode.toUpperCase() === passcode)) {
        app.showToast('A teacher with this unique passcode already exists.');
        return;
      }

      let createdTeacher = {
        id: `tch-${Date.now()}`,
        full_name: name,
        email,
        passcode,
        allowed_classroom_ids: scope === 'all' ? 'all' : [scope],
        is_active: true
      };

      if (hasLiveConfig() && sbClient() && session && session.passcode) {
        try {
          const remote = await sbClient().rpc('master_add_teacher', {
            p_master_passcode: session.passcode,
            p_full_name: name,
            p_email: email,
            p_passcode: passcode,
            p_allowed: scope === 'all' ? 'all' : [scope]
          });
          if (remote && remote.id) {
            createdTeacher = { ...remote, passcode };
          }
        } catch (err) {
          app.showToast(err.message || 'Could not add teacher in Supabase.');
          return;
        }
      }

      db.teachers.push(createdTeacher);
      app.saveDB();
      document.getElementById('masterAddTeacherForm').reset();
      renderMasterPanel();
      app.showToast(`Added teacher "${name}" (Passcode: ${passcode}).`);
    });

    document.getElementById('masterCreateBatchForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const db = app.getDB();
      const session = app.getSession();
      const location = document.getElementById('masterBatchLocation').value.trim();
      const batchName = document.getElementById('masterBatchName').value.trim();
      const code = document.getElementById('masterBatchCode').value.trim().toUpperCase();
      const pass = document.getElementById('masterBatchPassword').value.trim();

      if (!location || !batchName || !code || pass.length < 4) {
        app.showToast('Complete all batch fields (password min 4 characters).');
        return;
      }
      if (db.classrooms.some((c) => c.invite_code && c.invite_code.toUpperCase() === code)) {
        app.showToast('A batch with this batch code already exists.');
        return;
      }

      let createdCls = {
        id: `cls-${Date.now()}`,
        location,
        batch_name: batchName,
        invite_code: code,
        batch_password: pass,
        chat_cooldown_sec: 60,
        force_chat_open: false
      };

      if (hasLiveConfig() && sbClient() && session && session.passcode) {
        try {
          const remote = await sbClient().rpc('master_create_classroom', {
            p_master_passcode: session.passcode,
            p_location: location,
            p_batch_name: batchName,
            p_invite_code: code,
            p_batch_password: pass
          });
          if (remote && remote.id) {
            createdCls = { ...remote, invite_code: code, batch_password: pass };
          }
        } catch (err) {
          app.showToast(err.message || 'Could not create batch in Supabase.');
          return;
        }
      }

      db.classrooms.push(createdCls);
      app.saveDB();
      app.populateLocationAndBatchDropdowns();
      app.renderAllViews();
      document.getElementById('masterCreateBatchForm').reset();
      app.showToast(`Created batch "${location} · ${batchName}" (${code}).`);
    });

    document.getElementById('masterPasscodeForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const db = app.getDB();
      const session = app.getSession();
      const nextCode = document.getElementById('masterNewPasscode').value.trim().toUpperCase();
      if (nextCode.length < 4) {
        app.showToast('Master passcode must be at least 4 characters.');
        return;
      }
      if (hasLiveConfig() && sbClient() && session && session.passcode) {
        try {
          await sbClient().rpc('master_change_passcode', {
            p_current: session.passcode,
            p_next: nextCode
          });
          session.passcode = nextCode;
          app.setSession(session);
        } catch (err) {
          app.showToast(err.message || 'Could not update passcode in Supabase.');
          return;
        }
      }
      db.settings = { ...(db.settings || {}), master_passcode: nextCode };
      app.saveDB();
      app.showToast('Master Admin passcode updated.');
    });

    // Know Your Developer Editor Listeners
    document.getElementById('devPfpInput').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const res = await app.compressTinyAvatar(file);
        pendingDevAvatarUrl = res.dataUrl;
        document.getElementById('devEditorAvatarPreview').src = res.dataUrl;
        document.getElementById('devPfpCompressionNote').textContent =
          `Compressed: ${res.originalKb} KB → ${res.compressedKb} KB (128×128 WebP)`;
      } catch (err) {
        document.getElementById('devPfpCompressionNote').textContent = err.message;
      }
    });

    document.getElementById('masterDevProfileForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const db = app.getDB();
      const prev = db.developer_profile || {};
      const full_name = document.getElementById('devNameInput').value.trim();
      const headline = document.getElementById('devHeadlineInput').value.trim();
      const bio = document.getElementById('devBioInput').value.trim();
      const rawLinks = document.getElementById('devLinksInput').value;

      const links = rawLinks
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const parts = line.split('|').map((s) => s.trim());
          return parts.length >= 2
            ? { label: parts[0], url: parts[1] }
            : { label: 'Website', url: parts[0] };
        });

      const updated = {
        full_name,
        headline,
        bio,
        avatar_url: pendingDevAvatarUrl || prev.avatar_url || '',
        links
      };
      db.developer_profile = updated;
      app.saveDB();

      if (hasLiveConfig() && sbClient()) {
        await sbClient().upsertDeveloperProfile(updated).catch(() => {});
      }
      app.showToast('Updated "Know Your Developer" page.');
    });

    // Master Admin Student Apps (APK) Publisher
    document.getElementById('masterApkForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const db = app.getDB();
      const session = app.getSession();
      const title = document.getElementById('masterApkTitle').value.trim();
      const subject = document.getElementById('masterApkSubject').value.trim() || 'Android App';
      const scope = document.getElementById('masterApkScope').value;
      const fileInp = document.getElementById('masterApkFile');
      const file = fileInp.files && fileInp.files[0];
      const urlVal = document.getElementById('masterApkUrl').value.trim();

      if (!title || (!file && !urlVal)) {
        app.showToast('Enter an app name and either upload an APK file or provide its download URL/path.');
        return;
      }

      let sizeLabel = 'APK · Hosted';
      let blobUrl = null;
      let fileName = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.apk`;

      if (file) {
        const mb = file.size / (1024 * 1024);
        sizeLabel = mb >= 1 ? `APK · ${mb.toFixed(1)} MB` : `APK · ${Math.max(1, Math.round(file.size / 1024))} KB`;
        blobUrl = URL.createObjectURL(file);
        fileName = file.name;
      } else if (urlVal) {
        const lastPart = urlVal.split('?')[0].split('/').pop();
        if (lastPart && lastPart.includes('.')) fileName = lastPart;
      }

      const targets = scope === 'all' ? db.classrooms : db.classrooms.filter((c) => c.id === scope);
      for (let idx = 0; idx < targets.length; idx += 1) {
        const targetCls = targets[idx];
        let resId = `res-apk-${Date.now()}-${idx}`;
        if (hasLiveConfig() && sbClient() && session && session.passcode) {
          try {
            const remoteId = await sbClient().rpc('teacher_add_resource', {
              p_passcode: session.passcode,
              p_classroom_id: targetCls.id,
              p_title: title,
              p_subject: subject,
              p_category: 'Android App (APK)',
              p_file_size_label: sizeLabel,
              p_summary_text: `Android student app (${title}).`,
              p_download_url: urlVal || '',
              p_file_name: fileName
            });
            if (remoteId) resId = remoteId;
          } catch (_) {}
        }
        db.resources.unshift({
          id: resId,
          classroom_id: targetCls.id,
          title,
          subject,
          category: 'Android App (APK)',
          file_size_label: sizeLabel,
          blob_url: blobUrl,
          download_url: urlVal || '',
          file_name: fileName,
          summary_text: `Android student app (${title}).`
        });
      }

      app.saveDB();
      document.getElementById('masterApkForm').reset();
      document.getElementById('masterApkSubject').value = 'Android App';
      app.renderAllViews();
      app.showToast(`Published "${title}" to Study Material.`);
    });

    // Backend Connection Setup Modal
    const modal = document.getElementById('backendModal');
    const openBackendModal = () => {
      const cfg = loadLiveConfig() || {};
      const db = app.getDB();
      document.getElementById('cfgSupabaseUrl').value = cfg.supabaseUrl || '';
      document.getElementById('cfgSupabaseAnonKey').value = cfg.supabaseAnonKey || '';
      const whInp = document.getElementById('cfgDoubtWebhookUrl');
      if (whInp) whInp.value = (db.settings && db.settings.doubt_webhook_url) || '';
      document.getElementById('backendStatusMsg').classList.add('hidden');
      modal.classList.remove('hidden');
    };

    const btnSetup = document.getElementById('openBackendSetupBtn');
    if (btnSetup) btnSetup.addEventListener('click', openBackendModal);

    const openSetupIfHash = () => {
      if (window.location.hash === '#setup') openBackendModal();
    };
    window.addEventListener('hashchange', openSetupIfHash);
    openSetupIfHash();

    document.getElementById('closeBackendModalBtn').addEventListener('click', () => {
      modal.classList.add('hidden');
      if (window.location.hash === '#setup') {
        window.history.replaceState(null, '', window.location.pathname);
      }
    });

    document.getElementById('backendConfigForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const supabaseUrl = document.getElementById('cfgSupabaseUrl').value.trim();
      const supabaseAnonKey = document.getElementById('cfgSupabaseAnonKey').value.trim();
      const webhookUrl = (document.getElementById('cfgDoubtWebhookUrl')?.value || '').trim();
      const remember = document.getElementById('cfgRememberDevice').checked;
      const statusEl = document.getElementById('backendStatusMsg');

      const db = app.getDB();
      db.settings = { ...(db.settings || {}), doubt_webhook_url: webhookUrl };
      app.saveDB();

      if (!supabaseUrl || !supabaseAnonKey) {
        statusEl.textContent = 'Both URL and Anon Key are required.';
        statusEl.className = 'alert-box alert-error';
        statusEl.classList.remove('hidden');
        return;
      }

      saveLiveConfig({ supabaseUrl, supabaseAnonKey }, remember);
      try {
        await supabaseFetch('/rest/v1/classrooms?select=id,location,batch_name&limit=3', {});
        await syncLiveClassrooms();
        statusEl.textContent = 'Connected to Supabase and synced classroom batches.';
        statusEl.className = 'alert-box alert-ok';
        statusEl.classList.remove('hidden');
      } catch (err) {
        const msg = err.message || '';
        statusEl.textContent = msg.includes('classrooms') || msg.includes('schema cache')
          ? 'Keys saved and Supabase reached! Next, run supabase-setup.sql in your Supabase SQL Editor to create the classroom tables.'
          : `Saved, but query returned: ${msg}`;
        statusEl.className = 'alert-box alert-warn';
        statusEl.classList.remove('hidden');
      }
    });

    document.getElementById('resetToLocalBtn').addEventListener('click', () => {
      saveLiveConfig(null, false);
      supabaseSchemaReady = false;
      const db = app.getDB();
      const seedCreds = [
        { location: 'Delhi Center', match: 'Batch A', invite_code: 'DEL-A-2026', batch_password: 'delhiA@26' },
        { location: 'Delhi Center', match: 'Batch B', invite_code: 'DEL-B-2026', batch_password: 'delhiB@26' },
        { location: 'Jaipur Center', match: 'Batch A', invite_code: 'JPR-A-2026', batch_password: 'jaipurA@26' }
      ];
      db.classrooms.forEach((c, idx) => {
        if (!c.invite_code || !c.batch_password) {
          const seed = seedCreds.find((s) => c.location === s.location && c.batch_name.includes(s.match));
          c.invite_code = (seed && seed.invite_code) || `BATCH-${idx + 1}`;
          c.batch_password = (seed && seed.batch_password) || 'ipariksha2026';
        }
      });
      const validIds = new Set(db.classrooms.map((c) => c.id));
      const fallbackId = db.classrooms[0] && db.classrooms[0].id;
      if (fallbackId) {
        ['accounts', 'profiles', 'assessments', 'resources', 'notices'].forEach((col) => {
          if (Array.isArray(db[col])) {
            db[col].forEach((item) => { if (item && !validIds.has(item.classroom_id)) item.classroom_id = fallbackId; });
          }
        });
      }
      app.saveDB();
      app.populateLocationAndBatchDropdowns();
      app.renderAllViews();
      modal.classList.add('hidden');
      app.showToast('Disconnected from Supabase (local preview active).');
    });
  }

  window.iParikshaAdmin = {
    hasLiveConfig,
    verifyBatchLive,
    syncLiveClassrooms,
    syncWorkspaceLive,
    startOAuthLive,
    signInAccountFirstLive,
    signUpAccountFirstLive,
    renderAdminPanel,
    renderMasterPanel
  };

  document.addEventListener('DOMContentLoaded', async () => {
    bindAdminEvents();
    await syncLiveClassrooms();
    await handleOAuthReturnIfPresent();
  });
})();
