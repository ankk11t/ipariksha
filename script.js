/* ==========================================================================
   iPariksha — Core Classroom App, Unique Teacher Passcode, Master & Exams
   ========================================================================== */

(function () {
  'use strict';

  const STORAGE_KEY = 'ipariksha_classroom_data_v5';
  const SESSION_KEY = 'ipariksha_active_session_v5';
  const IDLE_LIMIT_SEC = 300;

  const BLOCKED_WORDS = ['spam', 'scam', 'cheat', 'leak', 'abuse'];
  const LINK_PATTERN = /(https?:\/\/|www\.|[a-z0-9-]+\.(com|in|org|net|io|me|ly)\b)/i;

  function createDefaultData() {
    return {
      settings: {
        brand_tag: '',
        theme_preset: 'cobalt',
        master_passcode: 'MASTER-2026',
        master_avatar_url: ''
      },
      developer_profile: {
        full_name: 'Ankit',
        headline: 'Developer · iPariksha',
        bio: 'Building iPariksha.',
        avatar_url: '',
        links: [{ label: 'Linktree', url: 'https://linktr.ee/ankk11t' }]
      },
      classrooms: [
        {
          id: 'cls-del-a',
          location: 'Delhi Center',
          batch_name: 'Batch A · Target 2026',
          invite_code: 'DEL-A-2026',
          batch_password: 'delhiA@26',
          chat_cooldown_sec: 60,
          force_chat_open: false
        },
        {
          id: 'cls-del-b',
          location: 'Delhi Center',
          batch_name: 'Batch B · Foundation',
          invite_code: 'DEL-B-2026',
          batch_password: 'delhiB@26',
          chat_cooldown_sec: 60,
          force_chat_open: false
        },
        {
          id: 'cls-jpr-a',
          location: 'Jaipur Center',
          batch_name: 'Batch A · Rankers',
          invite_code: 'JPR-A-2026',
          batch_password: 'jaipurA@26',
          chat_cooldown_sec: 45,
          force_chat_open: false
        }
      ],
      teachers: [
        {
          id: 'tch-del-a',
          full_name: 'Prof. Meera Nair',
          email: 'meera@ipariksha.in',
          passcode: 'MEERA-2026',
          allowed_classroom_ids: 'all',
          is_active: true
        },
        {
          id: 'tch-del-b',
          full_name: 'Prof. Vivek Joshi',
          email: 'vivek@ipariksha.in',
          passcode: 'VIVEK-2026',
          allowed_classroom_ids: ['cls-del-b'],
          is_active: true
        },
        {
          id: 'tch-jpr-a',
          full_name: 'Prof. S. Kulkarni',
          email: 'kulkarni@ipariksha.in',
          passcode: 'KULKARNI-2026',
          allowed_classroom_ids: ['cls-jpr-a'],
          is_active: true
        }
      ],
      accounts: [
        {
          id: 'stu-del-a-1',
          email: 'aarav@ipariksha.in',
          password: 'student123',
          full_name: 'Aarav Sharma',
          role: 'student',
          classroom_id: 'cls-del-a',
          provider: 'email'
        },
        {
          id: 'stu-del-a-2',
          email: 'diya@ipariksha.in',
          password: 'student123',
          full_name: 'Diya Verma',
          role: 'student',
          classroom_id: 'cls-del-a',
          provider: 'email'
        },
        {
          id: 'stu-del-a-3',
          email: 'kabir@ipariksha.in',
          password: 'student123',
          full_name: 'Kabir Mehta',
          role: 'student',
          classroom_id: 'cls-del-a',
          provider: 'email'
        }
      ],
      profiles: [
        { id: 'stu-del-a-1', classroom_id: 'cls-del-a', email: 'aarav@ipariksha.in', full_name: 'Aarav Sharma', role: 'student', is_banned: false },
        { id: 'stu-del-a-2', classroom_id: 'cls-del-a', email: 'diya@ipariksha.in', full_name: 'Diya Verma', role: 'student', is_banned: false },
        { id: 'stu-del-a-3', classroom_id: 'cls-del-a', email: 'kabir@ipariksha.in', full_name: 'Kabir Mehta', role: 'student', is_banned: false },
        { id: 'stu-del-b-1', classroom_id: 'cls-del-b', email: 'rohan@ipariksha.in', full_name: 'Rohan Gupta', role: 'student', is_banned: false },
        { id: 'stu-jpr-a-1', classroom_id: 'cls-jpr-a', email: 'ananya@ipariksha.in', full_name: 'Ananya Rathore', role: 'student', is_banned: false }
      ],
      notices: [
        {
          id: 'not-1',
          classroom_id: 'cls-del-a',
          title: 'Weekly Test & Chat Schedule',
          body: 'Tests and DPPs are posted in Tests & DPPs. Classroom Chat is open 9:00 AM–12:00 PM and 6:00 PM–9:00 PM IST.',
          is_pinned: true,
          created_at: '2026-12-01T09:00:00+05:30'
        },
        {
          id: 'not-2',
          classroom_id: 'cls-del-a',
          title: 'Syllabus Reminder',
          body: 'Revise Electrostatics Formula Sheet before attempting Mock Test 03.',
          is_pinned: false,
          created_at: '2026-11-30T18:15:00+05:30'
        },
        {
          id: 'not-3',
          classroom_id: 'cls-del-b',
          title: 'Batch B Orientation',
          body: 'Welcome to Batch B. Start with Kinematics DPP 01 in Tests & DPPs.',
          is_pinned: true,
          created_at: '2026-12-01T10:00:00+05:30'
        },
        {
          id: 'not-4',
          classroom_id: 'cls-jpr-a',
          title: 'Practice Schedule',
          body: 'Complete DPP 01 before tonight’s 6:00 PM IST chat session.',
          is_pinned: true,
          created_at: '2026-12-01T08:30:00+05:30'
        }
      ],
      assessments: [
        {
          id: 'asm-del-a-1',
          classroom_id: 'cls-del-a',
          title: 'Physics Mock Test 03 · Electrostatics & Capacitance',
          subject: 'Physics',
          type: 'test',
          paper_mode: 'mcq',
          scheduled_start: '2026-12-02T15:00:00+05:30',
          duration_sec: 1200,
          is_published: true,
          questions: [
            {
              id: 'q1',
              prompt: 'Two point charges +q and -q are placed at distance d apart. What is the electric potential at the midpoint of the line joining them?',
              options: ['Zero', '2kq / d', '-2kq / d', 'kq / d²'],
              correct_index: 0,
              marks: 4,
              negative: 1
            },
            {
              id: 'q2',
              prompt: 'A parallel-plate capacitor has capacitance C in air. If a dielectric slab of constant K = 4 fills the entire gap, the new capacitance becomes:',
              options: ['C / 4', '2C', '4C', '16C'],
              correct_index: 2,
              marks: 4,
              negative: 1
            },
            {
              id: 'q3',
              prompt: 'Which law directly relates total electric flux through a closed surface to the enclosed net charge?',
              options: ['Ampere’s Circuital Law', 'Gauss’s Law', 'Faraday’s Law', 'Biot–Savart Law'],
              correct_index: 1,
              marks: 4,
              negative: 1
            },
            {
              id: 'q4',
              prompt: 'Inside a hollow charged spherical conductor in electrostatic equilibrium, the electric field is:',
              options: ['Proportional to r', 'Inversely proportional to r²', 'Zero everywhere inside', 'Constant non-zero'],
              correct_index: 2,
              marks: 4,
              negative: 1
            }
          ]
        },
        {
          id: 'asm-del-a-2',
          classroom_id: 'cls-del-a',
          title: 'DPP 12 · Chemical Kinetics Rate Laws',
          subject: 'Chemistry',
          type: 'dpp',
          paper_mode: 'mcq',
          scheduled_start: '2026-12-02T15:30:00+05:30',
          duration_sec: 600,
          is_published: true,
          questions: [
            {
              id: 'q5',
              prompt: 'For a first-order reaction, the half-life t₁/₂ is:',
              options: ['Directly proportional to initial concentration', 'Independent of initial concentration', 'Inversely proportional to initial concentration', 'Proportional to square of rate constant'],
              correct_index: 1,
              marks: 4,
              negative: 1
            },
            {
              id: 'q6',
              prompt: 'What are the units of the rate constant k for a zero-order reaction?',
              options: ['s⁻¹', 'mol L⁻¹ s⁻¹', 'L mol⁻¹ s⁻¹', 'Dimensionless'],
              correct_index: 1,
              marks: 4,
              negative: 1
            },
            {
              id: 'q7',
              prompt: 'Increasing temperature typically increases the reaction rate because:',
              options: ['Activation energy decreases to zero', 'Fraction of molecules exceeding activation energy rises', 'Order of reaction increases', 'Rate constant becomes negative'],
              correct_index: 1,
              marks: 4,
              negative: 1
            }
          ]
        },
        {
          id: 'asm-del-b-1',
          classroom_id: 'cls-del-b',
          title: 'Batch B Foundation DPP 01 · Basic Kinematics',
          subject: 'Physics',
          type: 'dpp',
          paper_mode: 'mcq',
          scheduled_start: '2026-12-02T16:00:00+05:30',
          duration_sec: 600,
          is_published: true,
          questions: [
            {
              id: 'qb1',
              prompt: 'The slope of a velocity–time graph represents:',
              options: ['Displacement', 'Acceleration', 'Speed', 'Momentum'],
              correct_index: 1,
              marks: 4,
              negative: 1
            },
            {
              id: 'qb2',
              prompt: 'A body moving with uniform speed along a circular path has:',
              options: ['Zero acceleration', 'Constant velocity', 'Non-zero centripetal acceleration', 'Zero displacement in half revolution'],
              correct_index: 2,
              marks: 4,
              negative: 1
            }
          ]
        },
        {
          id: 'asm-jpr-a-1',
          classroom_id: 'cls-jpr-a',
          title: 'Jaipur Rankers Mock 01 · Differential Calculus',
          subject: 'Mathematics',
          type: 'test',
          paper_mode: 'mcq',
          scheduled_start: '2026-12-02T16:30:00+05:30',
          duration_sec: 900,
          is_published: true,
          questions: [
            {
              id: 'qj1',
              prompt: 'What is the derivative of sin(x²) with respect to x?',
              options: ['cos(x²)', '2x cos(x²)', '2x sin(x²)', '-2x cos(x²)'],
              correct_index: 1,
              marks: 4,
              negative: 1
            }
          ]
        }
      ],
      attempts: [
        {
          id: 'att-seed-1',
          assessment_id: 'asm-del-a-2',
          classroom_id: 'cls-del-a',
          student_id: 'stu-del-a-2',
          student_name: 'Diya Verma',
          answers_json: { q5: 1, q6: 1, q7: 1 },
          score: 12,
          max_score: 12,
          submitted_at: '2026-12-01T11:20:00+05:30'
        },
        {
          id: 'att-seed-2',
          assessment_id: 'asm-del-a-2',
          classroom_id: 'cls-del-a',
          student_id: 'stu-del-a-3',
          student_name: 'Kabir Mehta',
          answers_json: { q5: 1, q6: 0, q7: 1 },
          score: 7,
          max_score: 12,
          submitted_at: '2026-12-01T11:45:00+05:30'
        }
      ],
      resources: [
        {
          id: 'res-1',
          classroom_id: 'cls-del-a',
          title: 'Electrostatics & Gauss Law Formula Summary',
          subject: 'Physics',
          category: 'Formula Sheet',
          file_size_label: 'PDF · 320 KB',
          summary_text: 'Gauss Law: Flux = Q_enclosed / epsilon_0. Capacitance of parallel plate: C = K * epsilon_0 * A / d. Energy stored: U = 1/2 C V^2.'
        },
        {
          id: 'res-2',
          classroom_id: 'cls-del-a',
          title: 'Chemical Kinetics Order & Half-Life Notes',
          subject: 'Chemistry',
          category: 'Notes PDF',
          file_size_label: 'PDF · 245 KB',
          summary_text: 'Zero-order: [A] = [A]0 - kt, units mol L^-1 s^-1. First-order: t_1/2 = 0.693 / k (independent of initial concentration).'
        },
        {
          id: 'res-3',
          classroom_id: 'cls-del-b',
          title: 'Foundation Kinematics Equations Sheet',
          subject: 'Physics',
          category: 'Formula Sheet',
          file_size_label: 'PDF · 190 KB',
          summary_text: 'v = u + at; s = ut + 1/2 at^2; v^2 = u^2 + 2as. Slope of v-t graph is acceleration; area is displacement.'
        },
        {
          id: 'res-4',
          classroom_id: 'cls-jpr-a',
          title: 'Calculus Chain Rule & Limits Reference',
          subject: 'Mathematics',
          category: 'Notes PDF',
          file_size_label: 'PDF · 280 KB',
          summary_text: 'd/dx [f(g(x))] = f\'(g(x)) * g\'(x). Standard limit: lim(x->0) sin(x)/x = 1.'
        }
      ],
      doubt_threads: [
        {
          id: 'dbt-1',
          classroom_id: 'cls-del-a',
          student_id: 'stu-del-a-1',
          student_name: 'Aarav Sharma',
          subject: 'Gauss Law Hollow Sphere Field',
          status: 'open',
          messages: [
            { sender_id: 'stu-del-a-1', sender_name: 'Aarav Sharma', role: 'student', body: 'Why is the electric field zero inside a charged hollow conducting shell even if the shell has high surface charge density?', created_at: '2026-12-01T14:10:00+05:30' },
            { sender_id: 'tch-del-a', sender_name: 'Prof. Meera Nair', role: 'teacher', body: 'By symmetry, a concentric Gaussian sphere inside the shell encloses zero charge (Q_enclosed = 0), so net flux and radial field E must be zero everywhere inside.', created_at: '2026-12-01T14:35:00+05:30' }
          ]
        }
      ],
      discussion_messages: [
        {
          id: 'msg-1',
          classroom_id: 'cls-del-a',
          sender_id: 'tch-del-a',
          sender_name: 'Prof. Meera Nair',
          role: 'teacher',
          body: 'Morning shift open. Post your quick Physics Mock 03 schedule doubts here—remember this public feed clears automatically at 12:05 PM IST.',
          created_at: '2026-12-02T09:05:00+05:30'
        }
      ]
    };
  }

  let db = null;
  let session = null;
  let loginRole = 'student';
  let studentAuthStep = 'account'; // 'account' -> 'batch'
  let pendingAuthUser = null;
  let batchAccessMethod = 'dropdown';
  let emailAuthMode = 'signin';
  let currentView = 'hub';
  let currentTestFilter = 'all';
  let lastChatSentAt = 0;
  let idleSecondsRemaining = IDLE_LIMIT_SEC;
  let idleDisconnected = false;

  let activeExam = null;
  let examInterval = null;

  db = loadData();
  session = loadSession();

  function deduplicateTeachers(list) {
    const seen = new Map();
    (list || []).forEach((t) => {
      if (!t || !t.passcode) return;
      const key = String(t.passcode).trim().toUpperCase();
      seen.set(key, { ...t, passcode: key });
    });
    return Array.from(seen.values());
  }

  function loadData() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.classrooms) && Array.isArray(parsed.assessments)) {
          parsed.settings = parsed.settings || { brand_tag: '', theme_preset: 'cobalt', master_passcode: 'MASTER-2026', master_avatar_url: '' };
          parsed.teachers = deduplicateTeachers(parsed.teachers || createDefaultData().teachers);
          parsed.developer_profile = parsed.developer_profile || createDefaultData().developer_profile;
          return parsed;
        }
      }
    } catch (_) {}
    const fresh = createDefaultData();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(fresh));
    } catch (_) {}
    return fresh;
  }

  function saveData(data) {
    db = data || db;
    if (db && Array.isArray(db.teachers)) {
      db.teachers = deduplicateTeachers(db.teachers);
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
    } catch (_) {}
    applyCustomization();
  }

  function loadSession() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && parsed.classroom_id && parsed.user_id ? parsed : null;
    } catch (_) {
      return null;
    }
  }

  function saveSession(nextSession) {
    session = nextSession;
    try {
      if (nextSession) {
        localStorage.setItem(SESSION_KEY, JSON.stringify(nextSession));
      } else {
        localStorage.removeItem(SESSION_KEY);
      }
    } catch (_) {}
  }

  function applyCustomization() {
    const settings = (db && db.settings) || { brand_tag: '', theme_preset: 'cobalt' };
    if (settings.theme_preset && settings.theme_preset !== 'cobalt') {
      document.body.setAttribute('data-theme', settings.theme_preset);
    } else {
      document.body.removeAttribute('data-theme');
    }

    const tagEl = document.getElementById('brandSubtitleTag');
    if (tagEl) {
      if (settings.brand_tag && settings.brand_tag.trim()) {
        tagEl.textContent = settings.brand_tag.trim();
        tagEl.classList.remove('hidden');
      } else {
        tagEl.textContent = '';
        tagEl.classList.add('hidden');
      }
    }
  }

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function showToast(msg) {
    const el = document.getElementById('toastBanner');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.add('hidden'), 3400);
  }

  function getISTParts() {
    const now = new Date();
    const fmt = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    });
    const parts = fmt.formatToParts(now);
    const map = {};
    parts.forEach((p) => { map[p.type] = p.value; });
    const h = Number(map.hour);
    const m = Number(map.minute);
    const totalMins = h * 60 + m;
    const inMorning = totalMins >= 9 * 60 && totalMins < 12 * 60;
    const inEvening = totalMins >= 18 * 60 && totalMins < 21 * 60;
    return {
      timeStr: `${map.hour}:${map.minute}:${map.second}`,
      totalMins,
      inScheduledWindow: inMorning || inEvening,
      nextWipeLabel: totalMins < 12 * 60 + 5 ? '12:05 PM IST' : '9:05 PM IST',
      nextOpenLabel: totalMins < 9 * 60
        ? '09:00 AM IST'
        : totalMins < 18 * 60
          ? '06:00 PM IST'
          : '09:00 AM IST (tomorrow)'
    };
  }

  function formatDuration(sec) {
    const m = Math.floor(sec / 60);
    const s = Math.max(0, sec % 60);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function formatScheduleWindow(startIso, durationSec) {
    if (!startIso) return 'Anytime';
    const s = new Date(startIso);
    if (Number.isNaN(s.getTime())) return 'Scheduled';
    const e = new Date(s.getTime() + (durationSec || 600) * 1000);
    const dFmt = { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' };
    const tFmt = { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' };
    return `${s.toLocaleDateString('en-IN', dFmt)} · ${s.toLocaleTimeString('en-IN', tFmt)} – ${e.toLocaleTimeString('en-IN', tFmt)} IST`;
  }

  function currentClassroom() {
    if (!session) return null;
    return db.classrooms.find((c) => c.id === session.classroom_id) || db.classrooms[0] || null;
  }

  function getTeacherAllowedClassrooms() {
    if (!session) return [];
    if (session.role === 'master') return db.classrooms;
    const teacher = db.teachers.find((t) => t.id === session.user_id);
    if (!teacher || teacher.allowed_classroom_ids === 'all') return db.classrooms;
    return db.classrooms.filter((c) => teacher.allowed_classroom_ids.includes(c.id));
  }

  function isChatOpenForClassroom(cls) {
    if (!cls) return false;
    if (cls.force_chat_open) return true;
    return getISTParts().inScheduledWindow;
  }

  function tickClock() {
    const ist = getISTParts();
    const cls = currentClassroom();
    const forced = cls && cls.force_chat_open;
    const open = ist.inScheduledWindow || forced;

    const clockText = document.getElementById('istClockText');
    const winLabel = document.getElementById('istWindowLabel');
    const dot = document.getElementById('istDot');
    if (clockText) clockText.textContent = `IST ${ist.timeStr}`;
    if (dot) dot.classList.toggle('open', open);
    if (winLabel) {
      if (forced) winLabel.textContent = 'Chat Open';
      else if (ist.inScheduledWindow) winLabel.textContent = 'Shift Chat Open';
      else winLabel.textContent = `Chat Closed · Opens ${ist.nextOpenLabel}`;
    }

    if (session && cls) {
      const hubText = document.getElementById('hubChatStatusText');
      const hubCd = document.getElementById('hubCooldownLabel');
      if (hubText) {
        hubText.textContent = open
          ? 'Open now'
          : `Closed · Opens ${ist.nextOpenLabel}`;
      }
      if (hubCd) hubCd.textContent = `${cls.chat_cooldown_sec}s`;

      updateChatComposerState();
    }

    if (session && currentView === 'chat' && !idleDisconnected) {
      idleSecondsRemaining = Math.max(0, idleSecondsRemaining - 1);
      if (idleSecondsRemaining === 0) {
        idleDisconnected = true;
        updateChatComposerState();
      }
    }
  }

  function resetIdleTimer() {
    idleSecondsRemaining = IDLE_LIMIT_SEC;
    if (idleDisconnected) {
      idleDisconnected = false;
      updateChatComposerState();
    }
  }

  // ------------------------------------------------------------------------
  // Auth Gate: Student (Batch OR Code) vs Teacher (Unique Passcode Only)
  // ------------------------------------------------------------------------
  function populateLocationAndBatchDropdowns() {
    const locSelect = document.getElementById('locationSelect');
    const batchSelect = document.getElementById('batchSelect');
    if (!locSelect || !batchSelect) return;

    const locations = [...new Set(db.classrooms.map((c) => c.location))];
    const prevLoc = locSelect.value;
    locSelect.innerHTML = locations.map((loc) => `<option value="${esc(loc)}">${esc(loc)}</option>`).join('');
    if (prevLoc && locations.includes(prevLoc)) locSelect.value = prevLoc;

    const selectedLoc = locSelect.value;
    const matches = db.classrooms.filter((c) => c.location === selectedLoc);
    batchSelect.innerHTML = matches
      .map((c) => `<option value="${esc(c.id)}">${esc(c.batch_name)}</option>`)
      .join('');
  }

  function updateBatchMethodUI() {
    const useCode = batchAccessMethod === 'code';
    document.getElementById('batchDropdownRow').classList.toggle('hidden', useCode);
    document.getElementById('batchCodeOnlyRow').classList.toggle('hidden', !useCode);

    document.querySelectorAll('[data-batch-method]').forEach((btn) => {
      const active = btn.dataset.batchMethod === batchAccessMethod;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
  }

  function setStudentAuthStep(step, userObj = null) {
    studentAuthStep = step === 'batch' ? 'batch' : 'account';
    if (userObj !== undefined && step === 'batch') {
      pendingAuthUser = userObj;
    } else if (step === 'account') {
      pendingAuthUser = null;
    }

    const acctEl = document.getElementById('studentAccountStep');
    const batchEl = document.getElementById('studentBatchStep');
    if (acctEl) acctEl.classList.toggle('hidden', studentAuthStep === 'batch');
    if (batchEl) batchEl.classList.toggle('hidden', studentAuthStep !== 'batch');

    const badge = document.getElementById('pendingUserBadge');
    if (badge && pendingAuthUser) {
      badge.textContent = `Signed in as ${pendingAuthUser.full_name}${pendingAuthUser.email ? ` (${pendingAuthUser.email})` : ''}`;
    }
    if (studentAuthStep === 'batch') {
      populateLocationAndBatchDropdowns();
    }
    updateLoginRoleUI();
  }

  function showBatchJoinAfterLogin(userObj) {
    loginRole = 'student';
    document.getElementById('appShell').classList.add('hidden');
    document.getElementById('sessionPill').classList.add('hidden');
    document.getElementById('authGate').classList.remove('hidden');
    populateLocationAndBatchDropdowns();
    setStudentAuthStep('batch', userObj);
  }

  function updateLoginRoleUI() {
    const isTeacher = loginRole === 'teacher';
    document.querySelectorAll('[data-login-role]').forEach((btn) => {
      const active = btn.dataset.loginRole === loginRole;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });

    document.getElementById('studentLoginSection').classList.toggle('hidden', isTeacher);
    document.getElementById('teacherLoginSection').classList.toggle('hidden', !isTeacher);

    document.getElementById('gateHeading').textContent = isTeacher
      ? 'Teacher Sign In'
      : (studentAuthStep === 'batch' ? 'Join Classroom Batch' : 'Sign in to iPariksha');
    document.getElementById('gateLeadCopy').textContent = isTeacher
      ? 'Enter your teacher passcode.'
      : (studentAuthStep === 'batch' ? 'Pick a batch or enter a batch code.' : 'Sign in with Google, Apple, or email.');
    document.getElementById('enterClassroomBtn').textContent = isTeacher
      ? 'Sign In to Teacher Studio'
      : (studentAuthStep === 'batch'
          ? 'Join Classroom'
          : (emailAuthMode === 'signup' ? 'Create Account & Continue' : 'Sign In'));
    document.getElementById('authErrorBox').classList.add('hidden');
  }

  function initAuthGate() {
    const locSelect = document.getElementById('locationSelect');
    if (!locSelect) return;

    populateLocationAndBatchDropdowns();
    locSelect.addEventListener('change', populateLocationAndBatchDropdowns);

    document.querySelectorAll('[data-login-role]').forEach((btn) => {
      btn.addEventListener('click', () => {
        loginRole = btn.dataset.loginRole;
        updateLoginRoleUI();
      });
    });

    document.querySelectorAll('[data-batch-method]').forEach((btn) => {
      btn.addEventListener('click', () => {
        batchAccessMethod = btn.dataset.batchMethod;
        updateBatchMethodUI();
        document.getElementById('authErrorBox').classList.add('hidden');
      });
    });

    document.querySelectorAll('[data-email-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        emailAuthMode = btn.dataset.emailMode;
        document.querySelectorAll('[data-email-mode]').forEach((t) => {
          const active = t === btn;
          t.classList.toggle('active', active);
          t.setAttribute('aria-selected', String(active));
        });
        document.getElementById('signupNameRow').classList.toggle('hidden', emailAuthMode !== 'signup');
        updateLoginRoleUI();
      });
    });

    document.getElementById('switchLoginAccountBtn')?.addEventListener('click', () => {
      document.getElementById('batchPasswordInput').value = '';
      setStudentAuthStep('account');
    });

    document.getElementById('googleSignInBtn').addEventListener('click', () => startOAuthFlow('google'));
    document.getElementById('appleSignInBtn').addEventListener('click', () => startOAuthFlow('apple'));
    document.getElementById('authForm').addEventListener('submit', handleAuthSubmit);

    // Master Admin Modal from footer
    document.getElementById('openMasterLoginBtn').addEventListener('click', () => {
      document.getElementById('masterPasscodeInput').value = '';
      document.getElementById('masterLoginError').classList.add('hidden');
      document.getElementById('masterLoginModal').classList.remove('hidden');
    });
    document.getElementById('closeMasterLoginBtn').addEventListener('click', () => {
      document.getElementById('masterLoginModal').classList.add('hidden');
    });
    document.getElementById('masterLoginForm').addEventListener('submit', handleMasterLogin);

    updateBatchMethodUI();
    setStudentAuthStep('account');
  }

  async function handleMasterLogin(e) {
    e.preventDefault();
    const entered = document.getElementById('masterPasscodeInput').value.trim();
    const errEl = document.getElementById('masterLoginError');
    errEl.classList.add('hidden');

    const api = window.iParikshaAdmin;
    let verified = false;
    if (api && api.hasLiveConfig() && window.iParikshaSupabase) {
      try {
        verified = Boolean(await window.iParikshaSupabase.rpc('verify_master_passcode', { p_passcode: entered }));
      } catch (err) {
        if (err && (err.status === 404 || err.code === 'PGRST202')) {
          const expected = (db.settings && db.settings.master_passcode) || 'MASTER-2026';
          verified = entered.toUpperCase() === expected.toUpperCase();
        } else {
          verified = false;
        }
      }
    } else {
      const expected = (db.settings && db.settings.master_passcode) || 'MASTER-2026';
      verified = entered.toUpperCase() === expected.toUpperCase();
    }

    if (!verified) {
      errEl.textContent = 'Incorrect Master Admin passcode.';
      errEl.classList.remove('hidden');
      return;
    }

    document.getElementById('masterLoginModal').classList.add('hidden');
    const firstBatch = db.classrooms[0];
    saveSession({
      provider: 'master',
      user_id: '00000000-0000-0000-0000-000000000001',
      full_name: 'Master Admin',
      passcode: entered.toUpperCase(),
      role: 'master',
      classroom_id: firstBatch ? firstBatch.id : 'cls-del-a'
    });
    enterWorkspace();
  }

  async function verifyStudentClassroomGate() {
    const errBox = document.getElementById('authErrorBox');
    errBox.classList.add('hidden');

    const batchPassword = document.getElementById('batchPasswordInput').value;
    if (!batchPassword) {
      showAuthError('Please enter the Batch Password.');
      return null;
    }

    const api = window.iParikshaAdmin;

    if (batchAccessMethod === 'code') {
      const batchCode = document.getElementById('batchCodeInput').value.trim();
      if (!batchCode) {
        showAuthError('Please enter your Batch Code.');
        return null;
      }
      if (api && api.hasLiveConfig()) {
        const matchedId = await api.verifyBatchLive(null, batchCode, batchPassword);
        const cls = matchedId && db.classrooms.find((c) => c.id === matchedId);
        if (!cls) {
          showAuthError('Invalid batch code or batch password.');
          return null;
        }
        return cls;
      }
      const cls = db.classrooms.find((c) => c.invite_code.toUpperCase() === batchCode.toUpperCase());
      if (!cls || cls.batch_password !== batchPassword) {
        showAuthError('Invalid batch code or batch password.');
        return null;
      }
      return cls;
    }

    const classroomId = document.getElementById('batchSelect').value;
    const cls = db.classrooms.find((c) => c.id === classroomId);
    if (!cls) {
      showAuthError('Please select a valid classroom batch.');
      return null;
    }
    if (api && api.hasLiveConfig()) {
      const matchedId = await api.verifyBatchLive(classroomId, null, batchPassword);
      if (!matchedId) {
        showAuthError('Invalid batch password for the selected classroom.');
        return null;
      }
      return cls;
    }
    if (cls.batch_password !== batchPassword) {
      showAuthError('Invalid batch password for the selected classroom.');
      return null;
    }
    return cls;
  }

  function startOAuthFlow(provider) {
    const sb = window.iParikshaSupabase;
    if (!sb || !sb.isEnabled()) {
      showAuthError('Connect Supabase in Master Admin → Backend Config to use Google & Apple Sign-In.');
      return;
    }
    sb.startOAuth(provider);
  }

  async function handleAuthSubmit(e) {
    e.preventDefault();
    const errBox = document.getElementById('authErrorBox');
    errBox.classList.add('hidden');

    // TEACHER LOGIN: UNIQUE PASSCODE
    if (loginRole === 'teacher') {
      const code = document.getElementById('teacherUniquePasscodeInput').value.trim();
      if (!code) {
        showAuthError('Please enter your teacher passcode.');
        return;
      }

      let teacher = null;
      const api = window.iParikshaAdmin;
      if (api && api.hasLiveConfig() && window.iParikshaSupabase) {
        try {
          const remoteTeacher = await window.iParikshaSupabase.verifyUniqueTeacherPasscode(code);
          if (remoteTeacher) {
            teacher = { ...remoteTeacher, passcode: code.toUpperCase(), is_active: true };
            const existingIdx = db.teachers.findIndex(
              (t) => t.id === teacher.id || t.passcode.toUpperCase() === code.toUpperCase()
            );
            if (existingIdx >= 0) {
              db.teachers[existingIdx] = { ...db.teachers[existingIdx], ...teacher };
            } else {
              db.teachers.push(teacher);
            }
            saveData();
          }
        } catch (_) {}
      }
      if (!teacher && !(api && api.hasLiveConfig())) {
        teacher = db.teachers.find((t) => t.is_active !== false && t.passcode.toUpperCase() === code.toUpperCase());
      }
      if (!teacher) {
        showAuthError('Invalid teacher passcode.');
        return;
      }

      const firstBatchId = teacher.allowed_classroom_ids === 'all'
        ? (db.classrooms[0] && db.classrooms[0].id)
        : (teacher.allowed_classroom_ids[0] || (db.classrooms[0] && db.classrooms[0].id));

      if (!firstBatchId) {
        showAuthError('No batches exist yet. Ask Master Admin to create a batch.');
        return;
      }

      saveSession({
        provider: 'teacher_passcode',
        user_id: teacher.id,
        full_name: teacher.full_name,
        email: teacher.email || '',
        passcode: code.toUpperCase(),
        role: 'teacher',
        classroom_id: firstBatchId
      });
      enterWorkspace();
      return;
    }

    const api = window.iParikshaAdmin;

    // STUDENT STEP 2: ALREADY SIGNED IN -> VERIFY & JOIN ANY BATCH
    if (studentAuthStep === 'batch' && pendingAuthUser) {
      const cls = await verifyStudentClassroomGate();
      if (!cls) return;

      if (api && api.hasLiveConfig() && window.iParikshaSupabase && pendingAuthUser.access_token) {
        try {
          await window.iParikshaSupabase.upsertStudentProfile({
            id: pendingAuthUser.user_id,
            classroom_id: cls.id,
            email: pendingAuthUser.email || null,
            full_name: pendingAuthUser.full_name,
            role: 'student'
          }, pendingAuthUser.access_token);
        } catch (err) {
          showAuthError(err.message || 'Could not join batch.');
          return;
        }
      } else {
        const acct = db.accounts.find((a) => a.id === pendingAuthUser.user_id);
        if (acct) acct.classroom_id = cls.id;
        let prof = db.profiles.find((p) => p.id === pendingAuthUser.user_id);
        if (prof) {
          prof.classroom_id = cls.id;
        } else {
          db.profiles.push({
            id: pendingAuthUser.user_id,
            classroom_id: cls.id,
            email: pendingAuthUser.email,
            full_name: pendingAuthUser.full_name,
            role: 'student',
            is_banned: false
          });
        }
        saveData();
      }

      saveSession({
        provider: pendingAuthUser.provider || 'email',
        access_token: pendingAuthUser.access_token || null,
        user_id: pendingAuthUser.user_id,
        full_name: pendingAuthUser.full_name,
        email: pendingAuthUser.email || '',
        role: 'student',
        classroom_id: cls.id
      });
      pendingAuthUser = null;
      studentAuthStep = 'account';
      document.getElementById('batchPasswordInput').value = '';
      enterWorkspace();
      return;
    }

    // STUDENT STEP 1: EMAIL LOGIN OR CREATE ACCOUNT FIRST (NO BATCH REQUIRED YET)
    const email = document.getElementById('authEmailInput').value.trim().toLowerCase();
    const password = document.getElementById('authPasswordInput').value;

    if (!email || !password) {
      showAuthError('Please enter your email address and password.');
      return;
    }

    if (api && api.hasLiveConfig()) {
      try {
        if (emailAuthMode === 'signin') {
          const res = await api.signInAccountFirstLive(email, password);
          if (res.needsBatch) {
            setStudentAuthStep('batch', res.user);
            return;
          }
          enterWorkspace();
        } else {
          const fullName = document.getElementById('accountFullName').value.trim();
          if (!fullName || password.length < 6) {
            showAuthError('Enter your full name and a password of at least 6 characters.');
            return;
          }
          const user = await api.signUpAccountFirstLive(fullName, email, password);
          setStudentAuthStep('batch', user);
        }
      } catch (err) {
        showAuthError(err.message || 'Sign in failed.');
      }
      return;
    }

    // Offline / Disconnected local fallback
    if (emailAuthMode === 'signin') {
      const account = db.accounts.find((a) => a.email === email);
      if (!account) {
        showAuthError('No account found for this email. Switch to "Create Account" to register.');
        return;
      }
      if (account.password && account.password !== password) {
        showAuthError('Incorrect account password.');
        return;
      }
      const profile = db.profiles.find((p) => p.id === account.id);
      if (profile && profile.is_banned) {
        showAuthError('Your account has been restricted by the batch teacher.');
        return;
      }
      if (account.classroom_id && db.classrooms.some((c) => c.id === account.classroom_id)) {
        saveSession({
          provider: 'email',
          user_id: account.id,
          full_name: (profile && profile.full_name) || account.full_name,
          email: (profile && profile.email) || account.email,
          role: 'student',
          classroom_id: account.classroom_id
        });
        enterWorkspace();
      } else {
        setStudentAuthStep('batch', {
          provider: 'email',
          user_id: account.id,
          full_name: account.full_name,
          email: account.email
        });
      }
    } else {
      const fullName = document.getElementById('accountFullName').value.trim();
      if (!fullName || password.length < 6) {
        showAuthError('Please enter your full name and a password of at least 6 characters.');
        return;
      }
      if (db.accounts.some((a) => a.email === email)) {
        showAuthError('An account with this email already exists. Use Email Sign In.');
        return;
      }
      const newId = `stu-${Date.now()}`;
      db.accounts.push({
        id: newId,
        email,
        password,
        full_name: fullName,
        role: 'student',
        classroom_id: '',
        provider: 'email'
      });
      saveData();
      setStudentAuthStep('batch', {
        provider: 'email',
        user_id: newId,
        full_name: fullName,
        email
      });
    }
  }

  function showAuthError(msg) {
    const errBox = document.getElementById('authErrorBox');
    errBox.textContent = msg;
    errBox.classList.remove('hidden');
  }

  // ------------------------------------------------------------------------
  // Workspace Navigation & Teacher Batch Switcher
  // ------------------------------------------------------------------------
  function enterWorkspace() {
    if (!session) return;
    if (!db.classrooms.length) {
      leaveWorkspace();
      return;
    }

    if (!db.classrooms.some((c) => c.id === session.classroom_id)) {
      session.classroom_id = db.classrooms[0].id;
      saveSession(session);
    }

    if (session.role === 'teacher') {
      const t = db.teachers.find((item) => item.id === session.user_id);
      if (!t || t.is_active === false) {
        leaveWorkspace();
        return;
      }
      session.full_name = t.full_name;
    } else if (session.role === 'student') {
      const latestProfile = db.profiles.find((p) => p.id === session.user_id);
      if (latestProfile) session.full_name = latestProfile.full_name;
    }

    document.getElementById('authGate').classList.add('hidden');
    document.getElementById('appShell').classList.remove('hidden');
    document.getElementById('sessionPill').classList.remove('hidden');

    const isTeacherOnly = session.role === 'teacher';
    const isMaster = session.role === 'master';

    document.querySelectorAll('[data-student-tab="true"]').forEach((tab) => {
      tab.classList.toggle('hidden', isTeacherOnly || isMaster);
    });
    document.getElementById('adminNavTab').classList.toggle('hidden', !isTeacherOnly);
    document.getElementById('profileNavTab')?.classList.toggle('hidden', isMaster);
    document.getElementById('masterNavTab').classList.toggle('hidden', !isMaster);
    document.getElementById('teacherBatchSwitcherWrap').classList.toggle('hidden', !isTeacherOnly);

    refreshSessionHeader();
    populateTeacherBatchSwitcher();

    if (isMaster) switchView('master');
    else if (isTeacherOnly) switchView('admin');
    else switchView('hub');

    renderAllViews();
    tickClock();
    if (window.iParikshaAdmin && window.iParikshaAdmin.syncWorkspaceLive) {
      window.iParikshaAdmin.syncWorkspaceLive().catch(() => {});
    }
  }

  function populateTeacherBatchSwitcher() {
    const sel = document.getElementById('teacherBatchSwitcher');
    if (!sel || !session) return;
    const allowed = getTeacherAllowedClassrooms();
    sel.innerHTML = allowed
      .map((c) => `<option value="${esc(c.id)}">${esc(c.location)} · ${esc(c.batch_name)}</option>`)
      .join('');
    if (allowed.some((c) => c.id === session.classroom_id)) {
      sel.value = session.classroom_id;
    }
  }

  function switchActiveBatch(classroomId) {
    if (!session) return;
    session.classroom_id = classroomId;
    saveSession(session);
    refreshSessionHeader();
    renderAllViews();
    if (window.iParikshaAdmin && window.iParikshaAdmin.syncWorkspaceLive) {
      window.iParikshaAdmin.syncWorkspaceLive().catch(() => {});
    }
    const cls = currentClassroom();
    if (cls) showToast(`Switched to ${cls.location} · ${cls.batch_name}`);
  }

  function getAvatarUrlForUser(userId, role) {
    if (role === 'master') {
      return (db.settings && db.settings.master_avatar_url) || 'images/default-avatar.svg';
    }
    if (role === 'teacher') {
      const t = db.teachers.find((item) => item.id === userId);
      return (t && t.avatar_url) || 'images/default-avatar.svg';
    }
    const p = db.profiles.find((item) => item.id === userId);
    return (p && p.avatar_url) || 'images/default-avatar.svg';
  }

  function compressTinyAvatar(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const img = new Image();
        img.onload = async () => {
          const size = 128;
          const minDim = Math.min(img.width, img.height);
          const sx = Math.round((img.width - minDim) / 2);
          const sy = Math.round((img.height - minDim) / 2);

          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, size, size);

          const qualities = [0.6, 0.48, 0.36, 0.28, 0.2];
          let chosenDataUrl = null;
          let chosenBytes = 0;

          for (const q of qualities) {
            const url = canvas.toDataURL('image/webp', q);
            const approxBytes = Math.round((url.length * 3) / 4);
            chosenDataUrl = url;
            chosenBytes = approxBytes;
            if (approxBytes <= 12288) break; // <= 12 KB target
          }

          if (!chosenDataUrl || !chosenDataUrl.startsWith('data:image/webp')) {
            chosenDataUrl = canvas.toDataURL('image/jpeg', 0.55);
            chosenBytes = Math.round((chosenDataUrl.length * 3) / 4);
          }

          resolve({
            dataUrl: chosenDataUrl,
            originalKb: Math.max(1, Math.round(file.size / 1024)),
            compressedKb: Number((chosenBytes / 1024).toFixed(1))
          });
        };
        img.onerror = () => reject(new Error('Could not decode image file.'));
        img.src = ev.target.result;
      };
      reader.onerror = () => reject(new Error('Could not read file.'));
      reader.readAsDataURL(file);
    });
  }

  function refreshSessionHeader() {
    if (!session) return;
    const cls = currentClassroom();
    if (cls) {
      document.getElementById('sessionBatchLabel').textContent =
        session.role === 'master' ? 'All Centers' : `${cls.location} · ${cls.batch_name}`;
    }
    document.getElementById('sessionRoleLabel').textContent = session.role;
    document.getElementById('userGreeting').textContent = `${session.full_name} (${session.role})`;
    const av = document.getElementById('sessionAvatarImg');
    if (av) av.src = getAvatarUrlForUser(session.user_id, session.role);
  }

  function leaveWorkspace() {
    saveSession(null);
    document.getElementById('appShell').classList.add('hidden');
    document.getElementById('sessionPill').classList.add('hidden');
    document.getElementById('authGate').classList.remove('hidden');
    setStudentAuthStep('account');
    populateLocationAndBatchDropdowns();
  }

  function switchView(viewName) {
    if (session && session.role === 'teacher' && viewName !== 'admin' && viewName !== 'profile') {
      viewName = 'admin';
    }
    if (session && session.role === 'master' && viewName !== 'master') {
      viewName = 'master';
    }
    if (viewName === 'admin' && (!session || (session.role !== 'teacher' && session.role !== 'master'))) {
      showToast('Teacher access required.');
      return;
    }
    if (viewName === 'master' && (!session || session.role !== 'master')) {
      showToast('Master Admin access required.');
      return;
    }
    currentView = viewName;
    document.querySelectorAll('.ws-tab').forEach((tab) => {
      const active = tab.dataset.view === viewName;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', String(active));
    });
    document.querySelectorAll('.ws-view').forEach((sec) => {
      sec.classList.toggle('hidden', sec.id !== `view-${viewName}`);
    });

    if (viewName === 'chat') {
      resetIdleTimer();
      renderChatAndDoubts();
    } else if (viewName === 'profile') {
      renderProfileView();
    } else if (viewName === 'admin' && window.iParikshaAdmin) {
      window.iParikshaAdmin.renderAdminPanel();
    } else if (viewName === 'master' && window.iParikshaAdmin) {
      window.iParikshaAdmin.renderMasterPanel();
    }
  }

  let pendingProfileAvatarUrl = null;

  function renderProfileView() {
    if (!session || session.role === 'master') return;
    const isTeacher = session.role === 'teacher';
    const cls = currentClassroom();
    const record = isTeacher
      ? db.teachers.find((t) => t.id === session.user_id)
      : db.profiles.find((p) => p.id === session.user_id);

    pendingProfileAvatarUrl = null;
    const preview = document.getElementById('profileAvatarPreview');
    const nameInput = document.getElementById('profileFullNameInput');
    const emailInput = document.getElementById('profileEmailInput');
    const photoName = document.getElementById('profilePhotoUserName');
    const batchInfo = document.getElementById('profileBatchInfo');
    const roleTag = document.getElementById('profileRoleTag');
    const stats = document.getElementById('profilePfpStats');
    const savePfpBtn = document.getElementById('saveProfilePfpBtn');
    const pfpInput = document.getElementById('profilePfpInput');

    if (preview) preview.src = getAvatarUrlForUser(session.user_id, session.role);
    if (photoName) photoName.textContent = session.full_name;
    if (roleTag) roleTag.textContent = isTeacher ? 'TEACHER' : 'STUDENT';
    if (batchInfo) batchInfo.textContent = cls ? `${cls.location} · ${cls.batch_name}` : 'All Batches';
    if (stats) stats.textContent = '';
    if (savePfpBtn) savePfpBtn.disabled = true;
    if (pfpInput) pfpInput.value = '';

    if (nameInput) nameInput.value = (record && record.full_name) || session.full_name || '';
    if (emailInput) emailInput.value = (record && record.email) || session.email || '';

    const passRow = document.getElementById('profileStudentPasswordRow');
    const newPassInput = document.getElementById('profileNewPasswordInput');
    const passcodeRow = document.getElementById('profileTeacherPasscodeRow');
    const passcodeText = document.getElementById('profileTeacherPasscodeText');

    if (isTeacher) {
      passRow?.classList.add('hidden');
      passcodeRow?.classList.remove('hidden');
      document.getElementById('profileSwitchBatchBtn')?.classList.add('hidden');
      if (passcodeText) passcodeText.textContent = (record && record.passcode) || '--';
    } else {
      passcodeRow?.classList.add('hidden');
      document.getElementById('profileSwitchBatchBtn')?.classList.remove('hidden');
      const isEmailAcct = !session.provider || session.provider === 'email';
      passRow?.classList.toggle('hidden', !isEmailAcct);
      if (newPassInput) newPassInput.value = '';
    }
  }

  function renderAllViews() {
    if (!session) return;
    refreshSessionHeader();
    populateTeacherBatchSwitcher();
    renderHub();
    renderTestsList();
    renderNotesAndNotices();
    renderChatAndDoubts();
    renderProfileView();
    if (window.iParikshaAdmin) {
      if (session.role === 'teacher' || session.role === 'master') {
        window.iParikshaAdmin.renderAdminPanel();
      }
      if (session.role === 'master') {
        window.iParikshaAdmin.renderMasterPanel();
      }
    }
  }

  // ------------------------------------------------------------------------
  // Zone A: Classroom Hub
  // ------------------------------------------------------------------------
  function renderHub() {
    const cid = session.classroom_id;
    const cls = currentClassroom();
    const notices = db.notices.filter((n) => n.classroom_id === cid);
    const pinned = notices.find((n) => n.is_pinned) || notices[0];

    const titleEl = document.getElementById('hubHeading');
    const bodyEl = document.getElementById('pinnedNoticeBody');
    const dateEl = document.getElementById('pinnedNoticeDate');
    if (pinned) {
      titleEl.textContent = pinned.title;
      bodyEl.textContent = pinned.body;
      dateEl.textContent = new Date(pinned.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
    } else {
      titleEl.textContent = 'No active notices for this batch';
      bodyEl.textContent = 'Teacher announcements will appear here.';
      dateEl.textContent = '--';
    }

    const assessments = db.assessments.filter((a) => a.classroom_id === cid && a.is_published);
    const myAttempts = db.attempts.filter((at) => at.classroom_id === cid && at.student_id === session.user_id);
    const attemptedIds = new Set(myAttempts.map((a) => a.assessment_id));
    const pendingTest = assessments.find((a) => !attemptedIds.has(a.id)) || assessments[0];

    document.getElementById('navTestCount').textContent = String(assessments.length);
    const resources = db.resources.filter((r) => r.classroom_id === cid);
    document.getElementById('navNotesCount').textContent = String(resources.length);

    const nextBtn = document.getElementById('hubStartTestBtn');
    if (pendingTest) {
      const done = attemptedIds.has(pendingTest.id);
      document.getElementById('nextTestTypeBadge').textContent = pendingTest.type === 'dpp' ? 'DAILY PRACTICE (DPP)' : 'FULL TEST';
      document.getElementById('nextTestDuration').textContent = `${Math.round(pendingTest.duration_sec / 60)} mins · ${pendingTest.questions.length} Qs`;
      document.getElementById('nextTestTitle').textContent = pendingTest.title;
      document.getElementById('nextTestMeta').textContent = `${pendingTest.subject} · ${formatScheduleWindow(pendingTest.scheduled_start, pendingTest.duration_sec)}`;
      nextBtn.textContent = done ? 'Review Result' : 'Start Test';
      nextBtn.disabled = false;
      nextBtn.onclick = () => (done ? openAttemptReview(pendingTest.id) : startExam(pendingTest.id));
    } else {
      document.getElementById('nextTestTitle').textContent = 'No tests published yet';
      document.getElementById('nextTestMeta').textContent = 'Tests published by your teacher will appear here.';
      nextBtn.disabled = true;
    }

    const totalScore = myAttempts.reduce((acc, a) => acc + (a.score || 0), 0);
    const totalMax = myAttempts.reduce((acc, a) => acc + (a.max_score || 0), 0);
    document.getElementById('statTestsDone').textContent = String(myAttempts.length);
    document.getElementById('statAvgScore').textContent = totalMax > 0 ? `${Math.max(0, Math.round((totalScore / totalMax) * 100))}%` : '--%';
    document.getElementById('statNotesCount').textContent = String(resources.length);
    const openDoubts = db.doubt_threads.filter((d) => d.classroom_id === cid && d.status === 'open' && (session.role !== 'student' || d.student_id === session.user_id));
    document.getElementById('statDoubtsOpen').textContent = String(openDoubts.length);

    const latestList = document.getElementById('hubLatestNotes');
    latestList.innerHTML = resources.slice(0, 3).map((r) => `
      <li>
        <span>${esc(r.title)}</span>
        <button type="button" class="btn btn-ghost btn-sm" data-download-note="${esc(r.id)}">Download</button>
      </li>
    `).join('') || '<li><span>No study materials uploaded yet.</span></li>';
    bindDownloadButtons(latestList);

    document.getElementById('leaderboardBatchName').textContent = cls ? `${cls.location} · ${cls.batch_name}` : 'your batch';
    const classAttempts = db.attempts.filter((a) => a.classroom_id === cid);
    const byStudent = {};
    classAttempts.forEach((a) => {
      const prof = db.profiles.find((p) => p.id === a.student_id);
      const displayName = (prof && prof.full_name) || a.student_name || 'Student';
      if (!byStudent[a.student_id]) {
        byStudent[a.student_id] = { name: displayName, count: 0, best: -Infinity, scoreSum: 0, maxSum: 0 };
      }
      const s = byStudent[a.student_id];
      s.count += 1;
      s.best = Math.max(s.best, a.score || 0);
      s.scoreSum += (a.score || 0);
      s.maxSum += (a.max_score || 0);
    });
    const ranked = Object.values(byStudent).sort((a, b) => b.scoreSum - a.scoreSum);
    const lbBody = document.getElementById('leaderboardBody');
    lbBody.innerHTML = ranked.map((r, idx) => {
      const pct = r.maxSum > 0 ? Math.max(0, Math.round((r.scoreSum / r.maxSum) * 100)) : 0;
      return `
        <tr>
          <td class="mono-num">#${idx + 1}</td>
          <td>${esc(r.name)}</td>
          <td class="mono-num">${r.count}</td>
          <td class="mono-num">${r.best}</td>
          <td class="mono-num">${pct}%</td>
        </tr>
      `;
    }).join('') || '<tr><td colspan="5">No test attempts submitted in this batch yet.</td></tr>';
  }

  // ------------------------------------------------------------------------
  // Zone B: Tests & DPPs List + Exam Runner (MCQ + PDF OMR)
  // ------------------------------------------------------------------------
  function renderTestsList() {
    const cid = session.classroom_id;
    const all = db.assessments.filter((a) => a.classroom_id === cid && a.is_published);
    const myAttempts = db.attempts.filter((at) => at.classroom_id === cid && at.student_id === session.user_id);
    const attemptByAsm = {};
    myAttempts.forEach((at) => { attemptByAsm[at.assessment_id] = at; });

    const filtered = all.filter((a) => {
      if (currentTestFilter === 'test') return a.type === 'test';
      if (currentTestFilter === 'dpp') return a.type === 'dpp';
      if (currentTestFilter === 'completed') return Boolean(attemptByAsm[a.id]);
      return true;
    });

    const listEl = document.getElementById('testsList');
    listEl.innerHTML = filtered.map((a) => {
      const att = attemptByAsm[a.id];
      const maxMarks = a.questions.reduce((acc, q) => acc + (q.marks || 4), 0);
      return `
        <article class="test-row-card">
          <div>
            <div class="test-row-top">
              <span class="badge ${a.type === 'dpp' ? 'badge-review' : 'badge-primary'}">${a.type === 'dpp' ? 'DPP' : 'FULL TEST'}</span>
              <span class="mono-tag">${esc(a.subject)}${a.paper_mode === 'pdf_omr' ? ' · PDF+OMR' : ''}</span>
            </div>
            <h3 class="test-row-title">${esc(a.title)}</h3>
            <div class="test-row-specs">
              <span>${a.questions.length} Questions</span>
              <span>${Math.round(a.duration_sec / 60)} Mins</span>
              <span>Max ${maxMarks} Marks</span>
            </div>
            <p class="field-hint">${esc(formatScheduleWindow(a.scheduled_start, a.duration_sec))}</p>
          </div>
          <div class="test-row-bottom">
            ${att
              ? `<span class="badge badge-open">Submitted · ${att.score}/${att.max_score}</span>
                 <button type="button" class="btn btn-secondary" data-review-exam="${esc(a.id)}">View Answer Key</button>`
              : `<button type="button" class="btn btn-accent" data-start-exam="${esc(a.id)}">Start Test</button>`
            }
          </div>
        </article>
      `;
    }).join('') || '<div class="panel-block"><p>No assessments match this filter for your batch.</p></div>';

    listEl.querySelectorAll('[data-start-exam]').forEach((btn) => {
      btn.addEventListener('click', () => startExam(btn.dataset.startExam));
    });
    listEl.querySelectorAll('[data-review-exam]').forEach((btn) => {
      btn.addEventListener('click', () => openAttemptReview(btn.dataset.reviewExam));
    });
  }

  function startExam(assessmentId) {
    const asm = db.assessments.find((a) => a.id === assessmentId && a.classroom_id === session.classroom_id);
    if (!asm || !asm.questions.length) {
      showToast('Assessment has no questions yet.');
      return;
    }

    activeExam = {
      assessment: asm,
      index: 0,
      answers: {},
      marked: new Set(),
      visited: new Set([0]),
      startedAtMs: Date.now(),
      remainingSec: asm.duration_sec
    };

    const activeBody = document.getElementById('examActiveBody');
    const omrBody = document.getElementById('examOmrBody');
    const pdfFrame = document.getElementById('examPdfFrame');
    const pdfDl = document.getElementById('examPdfDownloadLink');
    const pdfMissingHint = document.getElementById('examPdfMissingHint');
    const isPdfOmr = asm.paper_mode === 'pdf_omr';

    document.getElementById('examOverlay').classList.remove('hidden');
    document.getElementById('examResultBody').classList.add('hidden');
    document.getElementById('examSubmitTopBtn').classList.remove('hidden');
    document.getElementById('examTimerPill').classList.remove('hidden');
    document.getElementById('examTypeChip').textContent = isPdfOmr ? `${asm.type.toUpperCase()} · PDF+OMR` : asm.type.toUpperCase();
    document.getElementById('examTitleHeader').textContent = asm.title;

    if (isPdfOmr) {
      activeBody.classList.add('hidden');
      omrBody.classList.remove('hidden');
      if (asm.paper_pdf_url) {
        pdfFrame.classList.remove('hidden');
        pdfFrame.src = asm.paper_pdf_url;
        pdfDl.classList.remove('hidden');
        pdfDl.href = asm.paper_pdf_url;
        pdfDl.download = asm.paper_pdf_name || 'question-paper.pdf';
        pdfMissingHint?.classList.add('hidden');
      } else {
        pdfFrame.classList.add('hidden');
        pdfFrame.removeAttribute('src');
        pdfDl.classList.add('hidden');
        pdfMissingHint?.classList.remove('hidden');
      }
      renderOmrSheet();
    } else {
      omrBody.classList.add('hidden');
      activeBody.classList.remove('hidden');
      pdfFrame.removeAttribute('src');
      renderExamQuestion();
      renderExamPalette();
    }

    updateExamTimerUI();

    clearInterval(examInterval);
    examInterval = setInterval(() => {
      if (!activeExam) return;
      const elapsed = Math.floor((Date.now() - activeExam.startedAtMs) / 1000);
      activeExam.remainingSec = Math.max(0, activeExam.assessment.duration_sec - elapsed);
      updateExamTimerUI();
      if (activeExam.remainingSec <= 0) {
        submitActiveExam(true);
      }
    }, 1000);
  }

  function updateExamTimerUI() {
    if (!activeExam) return;
    const pill = document.getElementById('examTimerPill');
    const val = document.getElementById('examTimerValue');
    val.textContent = formatDuration(activeExam.remainingSec);
    pill.classList.toggle('warn', activeExam.remainingSec <= 600 && activeExam.remainingSec > 120);
    pill.classList.toggle('critical', activeExam.remainingSec <= 120);
  }

  function renderExamQuestion() {
    const asm = activeExam.assessment;
    const q = asm.questions[activeExam.index];
    activeExam.visited.add(activeExam.index);

    document.getElementById('examQNumber').textContent = `Question ${activeExam.index + 1} of ${asm.questions.length}`;
    document.getElementById('examQMarks').textContent = `+${q.marks || 4} / -${q.negative ?? 1}`;
    document.getElementById('examQPrompt').textContent = q.prompt;

    const chosen = activeExam.answers[q.id];
    const letters = ['A', 'B', 'C', 'D'];
    const optsWrap = document.getElementById('examQOptions');
    optsWrap.innerHTML = q.options.map((opt, idx) => `
      <button type="button" class="q-option-btn ${chosen === idx ? 'selected' : ''}" role="radio" aria-checked="${chosen === idx}" data-opt-idx="${idx}">
        <span class="opt-key">${letters[idx]}</span>
        <span>${esc(opt)}</span>
      </button>
    `).join('');

    optsWrap.querySelectorAll('[data-opt-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeExam.answers[q.id] = Number(btn.dataset.optIdx);
        renderExamQuestion();
        renderExamPalette();
      });
    });

    document.getElementById('examPrevBtn').disabled = activeExam.index === 0;
  }

  function renderExamPalette() {
    const asm = activeExam.assessment;
    const grid = document.getElementById('examPaletteGrid');
    grid.innerHTML = asm.questions.map((q, idx) => {
      let cls = '';
      if (activeExam.marked.has(idx)) cls = 'review';
      else if (activeExam.answers[q.id] !== undefined) cls = 'answered';
      else if (activeExam.visited.has(idx)) cls = 'unanswered';
      if (idx === activeExam.index) cls += ' current';

      return `<button type="button" class="pal-btn ${cls}" data-jump-q="${idx}" aria-label="Question ${idx + 1}">${idx + 1}</button>`;
    }).join('');

    grid.querySelectorAll('[data-jump-q]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeExam.index = Number(btn.dataset.jumpQ);
        renderExamQuestion();
        renderExamPalette();
      });
    });
  }

  async function submitActiveExam(autoExpired = false) {
    if (!activeExam) return;
    clearInterval(examInterval);

    const asm = activeExam.assessment;
    const answersCopy = { ...activeExam.answers };
    const api = window.iParikshaAdmin;

    if (api && api.hasLiveConfig() && window.iParikshaSupabase && session && session.access_token) {
      try {
        const res = await window.iParikshaSupabase.rpc(
          'student_submit_direct',
          { p_assessment_id: asm.id, p_answers: answersCopy },
          session.access_token
        );
        if (res && Array.isArray(res.questions)) {
          asm.questions = res.questions;
        }
      } catch (err) {
        showToast(err.message || 'Could not save attempt to Supabase.');
      }
    }

    let score = 0;
    let maxScore = 0;
    let correctCount = 0;
    let wrongCount = 0;

    asm.questions.forEach((q) => {
      const m = q.marks || 4;
      const neg = q.negative ?? 1;
      maxScore += m;
      const ans = answersCopy[q.id];
      if (ans !== undefined) {
        if (ans === q.correct_index) {
          score += m;
          correctCount += 1;
        } else {
          score -= neg;
          wrongCount += 1;
        }
      }
    });

    const attempt = {
      id: `att-${Date.now()}`,
      assessment_id: asm.id,
      classroom_id: session.classroom_id,
      student_id: session.user_id,
      student_name: session.full_name,
      answers_json: answersCopy,
      score,
      max_score: maxScore,
      submitted_at: new Date().toISOString()
    };

    db.attempts = db.attempts.filter((a) => !(a.assessment_id === asm.id && a.student_id === session.user_id));
    db.attempts.push(attempt);
    saveData();

    showExamResult(asm, attempt, correctCount, wrongCount, autoExpired);
    renderAllViews();
  }

  function openAttemptReview(assessmentId) {
    const asm = db.assessments.find((a) => a.id === assessmentId && a.classroom_id === session.classroom_id);
    const attempt = db.attempts.find((at) => at.assessment_id === assessmentId && at.student_id === session.user_id);
    if (!asm || !attempt) return;

    let correctCount = 0;
    let wrongCount = 0;
    asm.questions.forEach((q) => {
      const ans = attempt.answers_json[q.id];
      if (ans !== undefined) {
        if (ans === q.correct_index) correctCount += 1;
        else wrongCount += 1;
      }
    });

    document.getElementById('examOverlay').classList.remove('hidden');
    document.getElementById('examTypeChip').textContent = 'KEY UNLOCKED';
    document.getElementById('examTitleHeader').textContent = asm.title;
    showExamResult(asm, attempt, correctCount, wrongCount, false);
  }

  function renderOmrSheet() {
    if (!activeExam) return;
    const asm = activeExam.assessment;
    const letters = ['A', 'B', 'C', 'D'];
    const answeredCount = asm.questions.filter((q) => activeExam.answers[q.id] !== undefined).length;
    const counter = document.getElementById('omrAnsweredCounter');
    if (counter) {
      counter.textContent = `${answeredCount} of ${asm.questions.length} answered`;
    }

    const rowsEl = document.getElementById('omrSheetRows');
    if (!rowsEl) return;
    rowsEl.innerHTML = asm.questions.map((q, idx) => {
      const chosen = activeExam.answers[q.id];
      return `
        <div class="omr-row">
          <span class="omr-q-num">Q${idx + 1}</span>
          <div class="omr-bubbles" role="radiogroup" aria-label="Question ${idx + 1}">
            ${letters.map((letter, optIdx) => `
              <button type="button" class="omr-bubble ${chosen === optIdx ? 'selected' : ''}" role="radio" aria-checked="${chosen === optIdx}" data-omr-q="${esc(q.id)}" data-omr-opt="${optIdx}">${letter}</button>
            `).join('')}
          </div>
          <button type="button" class="omr-clear-btn" data-omr-clear="${esc(q.id)}" aria-label="Clear question ${idx + 1}" ${chosen === undefined ? 'disabled' : ''}>×</button>
        </div>
      `;
    }).join('');

    rowsEl.querySelectorAll('[data-omr-q]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!activeExam) return;
        activeExam.answers[btn.dataset.omrQ] = Number(btn.dataset.omrOpt);
        renderOmrSheet();
      });
    });

    rowsEl.querySelectorAll('[data-omr-clear]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!activeExam) return;
        delete activeExam.answers[btn.dataset.omrClear];
        renderOmrSheet();
      });
    });
  }

  function showExamResult(asm, attempt, correctCount, wrongCount, autoExpired) {
    document.getElementById('examActiveBody').classList.add('hidden');
    document.getElementById('examOmrBody')?.classList.add('hidden');
    document.getElementById('examPdfFrame')?.removeAttribute('src');
    document.getElementById('examSubmitTopBtn').classList.add('hidden');
    document.getElementById('examTimerPill').classList.add('hidden');
    document.getElementById('examResultBody').classList.remove('hidden');

    document.getElementById('resultHeadline').textContent = autoExpired
      ? 'Time Expired — Auto-Submitted & Graded'
      : 'Submitted & Graded — Answer Key Unlocked';
    document.getElementById('resScoreVal').textContent = `${attempt.score} / ${attempt.max_score}`;
    document.getElementById('resCorrectVal').textContent = String(correctCount);
    document.getElementById('resWrongVal').textContent = String(wrongCount);
    const attempted = correctCount + wrongCount;
    const acc = attempted > 0 ? Math.round((correctCount / attempted) * 100) : 0;
    document.getElementById('resAccuracyVal').textContent = `${acc}%`;

    const letters = ['A', 'B', 'C', 'D'];
    document.getElementById('resultBreakdownList').innerHTML = asm.questions.map((q, idx) => {
      const chosen = attempt.answers_json[q.id];
      const isCorrect = chosen === q.correct_index;
      const statusText = chosen === undefined
        ? 'Unattempted'
        : isCorrect ? 'Correct' : 'Incorrect';
      return `
        <article class="key-card ${isCorrect ? 'correct' : chosen !== undefined ? 'wrong' : ''}">
          <div class="q-meta-bar">
            <span class="mono-num">Q${idx + 1} · ${statusText}</span>
            <span class="mono-tag">Answer: ${letters[q.correct_index]}</span>
          </div>
          <p><strong>${esc(q.prompt)}</strong></p>
          <p class="field-hint">
            Your choice: ${chosen !== undefined ? `${letters[chosen]} — ${esc(q.options[chosen])}` : 'None'}<br>
            Correct choice: ${letters[q.correct_index]} — ${esc(q.options[q.correct_index])}
          </p>
        </article>
      `;
    }).join('');
  }

  // ------------------------------------------------------------------------
  // Zone C: Study Material & Notices
  // ------------------------------------------------------------------------
  function renderNotesAndNotices() {
    const cid = session.classroom_id;
    const q = (document.getElementById('notesSearchInput').value || '').trim().toLowerCase();
    const resources = db.resources
      .filter((r) => r.classroom_id === cid)
      .filter((r) =>
        !q ||
        r.title.toLowerCase().includes(q) ||
        r.subject.toLowerCase().includes(q) ||
        (r.category || '').toLowerCase().includes(q)
      );

    const tbody = document.getElementById('notesTableBody');
    tbody.innerHTML = resources.map((r) => {
      const isApk = r.category === 'Android App (APK)' || (r.file_name && r.file_name.toLowerCase().endsWith('.apk')) || (r.download_url && r.download_url.toLowerCase().includes('.apk'));
      return `
      <tr>
        <td>${esc(r.title)}</td>
        <td><span class="mono-tag">${esc(r.subject)}</span></td>
        <td class="mono-num">${esc(r.category ? `${r.category} · ${r.file_size_label}` : r.file_size_label)}</td>
        <td><button type="button" class="btn btn-primary btn-sm" data-download-note="${esc(r.id)}">${isApk ? 'Download APK' : 'Download'}</button></td>
      </tr>
    `;
    }).join('') || '<tr><td colspan="4">No study materials match your filter.</td></tr>';
    bindDownloadButtons(tbody);

    const notices = db.notices.filter((n) => n.classroom_id === cid);
    document.getElementById('allNoticesList').innerHTML = notices.map((n) => `
      <article class="notice-card">
        <span class="badge ${n.is_pinned ? 'badge-urgent' : 'badge-closed'}">${n.is_pinned ? 'PINNED' : 'NOTICE'}</span>
        <h4>${esc(n.title)}</h4>
        <p>${esc(n.body)}</p>
      </article>
    `).join('') || '<p>No notices posted for this batch.</p>';
  }

  function bindDownloadButtons(container) {
    container.querySelectorAll('[data-download-note]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const note = db.resources.find((r) => r.id === btn.dataset.downloadNote);
        if (!note) return;

        if (note.download_url) {
          triggerDownload(note.download_url, note.file_name || `${note.title}.apk`, true);
          showToast(`Downloading ${note.title}...`);
          return;
        }

        if (note.blob_url) {
          triggerDownload(note.blob_url, note.file_name || `${note.title}.webp`);
          showToast(`Downloading ${note.title}...`);
          return;
        }

        if (note.category === 'Android App (APK)') {
          showToast('No APK file or download link attached.');
          return;
        }

        const content = [
          `iPariksha Classroom Study Material`,
          `Title: ${note.title}`,
          `Subject: ${note.subject}`,
          `Category: ${note.category || 'Study Notes'}`,
          `--------------------------------------------------`,
          note.summary_text || 'Study material shared in your classroom.'
        ].join('\n');
        const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        triggerDownload(url, `${note.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.txt`);
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        showToast(`Downloaded: ${note.title}`);
      });
    });
  }

  function triggerDownload(url, filename, newTabFallback = false) {
    const a = document.createElement('a');
    a.href = url;
    if (filename) a.download = filename;
    if (newTabFallback && /^https?:\/\//i.test(url)) {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    }
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  // ------------------------------------------------------------------------
  // Zone D: Shift Chat & Doubts
  // ------------------------------------------------------------------------
  function renderChatAndDoubts() {
    const cid = session.classroom_id;
    const msgs = db.discussion_messages.filter((m) => m.classroom_id === cid);
    const feed = document.getElementById('publicChatFeed');
    feed.innerHTML = msgs.map((m) => `
      <div class="chat-msg ${m.role === 'teacher' || m.role === 'master' ? 'teacher-msg' : ''}">
        <div class="chat-msg-head">
          <span class="chat-msg-sender inline-pair">
            <img src="${esc(getAvatarUrlForUser(m.sender_id, m.role))}" alt="" class="msg-avatar" width="24" height="24">
            <span>${esc(m.sender_name)} ${m.role === 'teacher' ? '· Teacher' : m.role === 'master' ? '· Master' : ''}</span>
          </span>
          <span class="chat-msg-time">${new Date(m.created_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })} IST</span>
        </div>
        <p class="chat-msg-body">${esc(m.body)}</p>
      </div>
    `).join('') || '<p class="field-hint">No messages yet.</p>';
    feed.scrollTop = feed.scrollHeight;

    updateChatComposerState();
    renderStudentDoubtInbox();
  }

  function updateChatComposerState() {
    const cls = currentClassroom();
    if (!cls) return;

    const open = isChatOpenForClassroom(cls);
    const ist = getISTParts();
    const badge = document.getElementById('chatWindowStateBadge');
    const banner = document.getElementById('chatLockedBanner');
    const input = document.getElementById('publicChatInput');
    const sendBtn = document.getElementById('sendPublicChatBtn');
    const cdDisplay = document.getElementById('chatCooldownDisplay');
    const hint = document.getElementById('chatComposerHint');

    if (cdDisplay) cdDisplay.textContent = `${cls.chat_cooldown_sec}s`;

    if (badge) {
      badge.textContent = open ? 'OPEN' : 'CLOSED';
      badge.className = `badge ${open ? 'badge-open' : 'badge-closed'}`;
    }

    if (!open) {
      banner.textContent = `Discussion room is open only during 9:00 AM–12:00 PM and 6:00 PM–9:00 PM IST (next session: ${ist.nextOpenLabel}). You can still send private doubts anytime.`;
      banner.classList.remove('hidden');
      input.disabled = true;
      sendBtn.disabled = true;
      hint.textContent = `Next discussion window opens at ${ist.nextOpenLabel}.`;
      return;
    }

    if (idleDisconnected) {
      banner.textContent = 'Paused after 5 minutes of inactivity. Click the message box to rejoin.';
      banner.classList.remove('hidden');
      input.disabled = false;
      sendBtn.disabled = true;
      hint.textContent = 'Click the message box to reconnect.';
      return;
    }

    banner.classList.add('hidden');
    input.disabled = false;

    const elapsedSec = Math.floor((Date.now() - lastChatSentAt) / 1000);
    const remainingCd = Math.max(0, cls.chat_cooldown_sec - elapsedSec);
    if (remainingCd > 0 && session.role === 'student') {
      sendBtn.disabled = true;
      sendBtn.textContent = `${remainingCd}s`;
      hint.textContent = `Please wait ${remainingCd}s before sending your next message.`;
    } else {
      sendBtn.disabled = false;
      sendBtn.textContent = 'Send';
      hint.textContent = 'Discussion open · External links are not permitted.';
    }
  }

  function handleSendPublicChat(e) {
    e.preventDefault();
    resetIdleTimer();
    const cls = currentClassroom();
    if (!cls || !isChatOpenForClassroom(cls)) {
      showToast('Discussion room is closed outside 9–12 AM & 6–9 PM IST.');
      return;
    }

    const input = document.getElementById('publicChatInput');
    const text = input.value.trim();
    if (!text) return;

    if (LINK_PATTERN.test(text)) {
      showToast('External links are not allowed in classroom chat.');
      return;
    }
    const lower = text.toLowerCase();
    if (BLOCKED_WORDS.some((w) => lower.includes(w))) {
      showToast('Message blocked by classroom moderation filter.');
      return;
    }

    const elapsedSec = Math.floor((Date.now() - lastChatSentAt) / 1000);
    if (session.role === 'student' && elapsedSec < cls.chat_cooldown_sec) {
      showToast(`Please wait ${cls.chat_cooldown_sec - elapsedSec}s before posting again.`);
      return;
    }

    db.discussion_messages.push({
      id: `msg-${Date.now()}`,
      classroom_id: cls.id,
      sender_id: session.user_id,
      sender_name: session.full_name,
      role: session.role,
      body: text,
      created_at: new Date().toISOString()
    });
    lastChatSentAt = Date.now();
    input.value = '';
    saveData();
    renderChatAndDoubts();

    const api = window.iParikshaAdmin;
    if (api && api.hasLiveConfig() && window.iParikshaSupabase && session.access_token) {
      window.iParikshaSupabase.rpc('student_post_chat', { p_body: text }, session.access_token).catch(() => {});
    }
  }

  function resolveBatchTeacher(classroomId) {
    const matches = (db.teachers || []).filter(
      (t) => t.is_active !== false && (t.allowed_classroom_ids === 'all' || (Array.isArray(t.allowed_classroom_ids) && t.allowed_classroom_ids.includes(classroomId)))
    );
    return matches.find((t) => t.email && t.email.trim()) || matches[0] || null;
  }

  function resolveStudentEmail(thread) {
    if (thread && thread.student_email) return thread.student_email.trim();
    const prof = (db.profiles || []).find((p) => p.id === (thread && thread.student_id));
    if (prof && prof.email) return prof.email.trim();
    const acct = (db.accounts || []).find((a) => a.id === (thread && thread.student_id));
    return (acct && acct.email ? acct.email.trim() : '');
  }

  function buildMailtoUrl(toEmail, subject, body) {
    if (!toEmail) return '';
    return `mailto:${encodeURIComponent(toEmail)}?subject=${encodeURIComponent(subject || '')}&body=${encodeURIComponent(body || '')}`;
  }

  async function sendDoubtEmailNotification(payload) {
    if (!payload || !payload.toEmail) {
      return { ok: false, reason: 'missing_email' };
    }
    const webhook = (db.settings && db.settings.doubt_webhook_url) || '';
    const endpoint = webhook.trim() || '/api/send-doubt-email';
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));
      return { ok: Boolean(res.ok && data.ok !== false), ...data };
    } catch (_) {
      return { ok: false, reason: 'offline_or_static' };
    }
  }

  function renderStudentDoubtInbox() {
    const cid = session.classroom_id;
    const cls = currentClassroom();
    const batchTeacher = resolveBatchTeacher(cid);
    const teacherEmail = (batchTeacher && batchTeacher.email) || '';
    const studentProfile = db.profiles.find((p) => p.id === session.user_id);
    const studentEmail = session.email || (studentProfile && studentProfile.email) || '';

    const recipientHint = document.getElementById('doubtRecipientHint');
    if (recipientHint) {
      if (teacherEmail) {
        recipientHint.textContent = studentEmail
          ? `Emails notify ${batchTeacher.full_name} (${teacherEmail}).`
          : `Emails notify ${batchTeacher.full_name} (${teacherEmail}). Add your email in Profile to receive replies.`;
      } else {
        recipientHint.textContent = 'Only visible to you and your batch teacher.';
      }
    }

    const threads = db.doubt_threads.filter(
      (d) => d.classroom_id === cid && (session.role !== 'student' || d.student_id === session.user_id)
    );
    const wrap = document.getElementById('studentDoubtThreads');
    wrap.innerHTML = threads.map((t) => {
      const mailHref = teacherEmail
        ? buildMailtoUrl(
            teacherEmail,
            `[iPariksha Doubt] ${t.subject}`,
            t.messages.map((m) => `${m.sender_name}: ${m.body}`).join('\n')
          )
        : '';
      return `
      <article class="doubt-card">
        <div class="doubt-card-head">
          <span class="doubt-card-title">${esc(t.subject)}</span>
          <div class="inline-pair">
            ${mailHref ? `<a href="${esc(mailHref)}" target="_blank" rel="noopener" class="btn btn-ghost btn-sm" title="Send via email app">Email Teacher</a>` : ''}
            <span class="badge ${t.status === 'resolved' ? 'badge-open' : 'badge-urgent'}">${esc(t.status)}</span>
          </div>
        </div>
        <div class="doubt-msgs">
          ${t.messages.map((m) => `
            <div class="doubt-bubble ${m.role === 'teacher' || m.role === 'master' ? 'from-teacher' : ''}">
              <strong>${esc(m.sender_name)}:</strong> ${esc(m.body)}
            </div>
          `).join('')}
        </div>
        <form class="doubt-reply-inline" data-reply-doubt="${esc(t.id)}">
          <input type="text" placeholder="Add follow-up reply..." required>
          <button type="submit" class="btn btn-secondary btn-sm">Reply</button>
        </form>
      </article>
    `;
    }).join('') || '<p class="field-hint">No private doubt threads yet. Ask a question above.</p>';

    wrap.querySelectorAll('[data-reply-doubt]').forEach((form) => {
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const input = form.querySelector('input');
        const body = input.value.trim();
        if (!body) return;
        const thread = db.doubt_threads.find((t) => t.id === form.dataset.replyDoubt);
        if (!thread) return;
        thread.messages.push({
          sender_id: session.user_id,
          sender_name: session.full_name,
          role: session.role,
          body,
          created_at: new Date().toISOString()
        });
        saveData();
        renderAllViews();

        const api = window.iParikshaAdmin;
        if (api && api.hasLiveConfig() && window.iParikshaSupabase && session.access_token) {
          window.iParikshaSupabase.rpc('student_post_doubt', { p_subject: thread.subject, p_body: body, p_thread_id: thread.id }, session.access_token).catch(() => {});
        }

        if (teacherEmail) {
          const sent = await sendDoubtEmailNotification({
            direction: 'student_to_teacher',
            toEmail: teacherEmail,
            replyToEmail: studentEmail,
            senderName: session.full_name,
            recipientName: batchTeacher.full_name,
            batchLabel: cls ? `${cls.location} · ${cls.batch_name}` : 'Classroom',
            subject: thread.subject,
            body
          });
          showToast(sent.ok ? `Reply sent & emailed to ${teacherEmail}.` : 'Reply sent to teacher inbox.');
        } else {
          showToast('Reply sent to teacher inbox.');
        }
      });
    });
  }

  async function handleNewDoubtSubmit(e) {
    e.preventDefault();
    const subject = document.getElementById('doubtSubjectInput').value.trim();
    const body = document.getElementById('doubtBodyInput').value.trim();
    if (!subject || !body) return;

    const cls = currentClassroom();
    const batchTeacher = resolveBatchTeacher(session.classroom_id);
    const teacherEmail = (batchTeacher && batchTeacher.email) || '';
    const studentProfile = db.profiles.find((p) => p.id === session.user_id);
    const studentEmail = session.email || (studentProfile && studentProfile.email) || '';

    let newThreadId = `dbt-${Date.now()}`;
    const api = window.iParikshaAdmin;
    if (api && api.hasLiveConfig() && window.iParikshaSupabase && session.access_token) {
      try {
        const remoteId = await window.iParikshaSupabase.rpc('student_post_doubt', { p_subject: subject, p_body: body, p_thread_id: null }, session.access_token);
        if (remoteId) newThreadId = remoteId;
      } catch (_) {}
    }

    db.doubt_threads.unshift({
      id: newThreadId,
      classroom_id: session.classroom_id,
      student_id: session.user_id,
      student_name: session.full_name,
      student_email: studentEmail,
      subject,
      status: 'open',
      messages: [
        {
          sender_id: session.user_id,
          sender_name: session.full_name,
          role: session.role,
          body,
          created_at: new Date().toISOString()
        }
      ]
    });
    document.getElementById('doubtSubjectInput').value = '';
    document.getElementById('doubtBodyInput').value = '';
    saveData();
    renderAllViews();

    if (teacherEmail) {
      const sent = await sendDoubtEmailNotification({
        direction: 'student_to_teacher',
        toEmail: teacherEmail,
        replyToEmail: studentEmail,
        senderName: session.full_name,
        recipientName: batchTeacher.full_name,
        batchLabel: cls ? `${cls.location} · ${cls.batch_name}` : 'Classroom',
        subject,
        body
      });
      showToast(sent.ok ? `Doubt submitted & emailed to ${teacherEmail}.` : `Doubt submitted to ${batchTeacher.full_name}.`);
    } else {
      showToast('Private doubt submitted to your batch teacher.');
    }
  }

  function bindEvents() {
    document.getElementById('switchAccountBtn').addEventListener('click', leaveWorkspace);
    document.getElementById('teacherBatchSwitcher').addEventListener('change', (e) => {
      switchActiveBatch(e.target.value);
    });

    document.querySelectorAll('.ws-tab').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });

    document.querySelectorAll('[data-jump-view]').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.jumpView));
    });

    document.querySelectorAll('[data-test-filter]').forEach((chip) => {
      chip.addEventListener('click', () => {
        currentTestFilter = chip.dataset.testFilter;
        document.querySelectorAll('[data-test-filter]').forEach((c) => c.classList.toggle('active', c === chip));
        renderTestsList();
      });
    });

    document.getElementById('notesSearchInput').addEventListener('input', renderNotesAndNotices);
    document.getElementById('publicChatForm').addEventListener('submit', handleSendPublicChat);
    document.getElementById('publicChatInput').addEventListener('focus', resetIdleTimer);
    document.getElementById('newDoubtForm').addEventListener('submit', handleNewDoubtSubmit);

    document.getElementById('examPrevBtn').addEventListener('click', () => {
      if (activeExam && activeExam.index > 0) {
        activeExam.index -= 1;
        renderExamQuestion();
        renderExamPalette();
      }
    });

    document.getElementById('examSaveNextBtn').addEventListener('click', () => {
      if (!activeExam) return;
      activeExam.marked.delete(activeExam.index);
      if (activeExam.index < activeExam.assessment.questions.length - 1) {
        activeExam.index += 1;
      }
      renderExamQuestion();
      renderExamPalette();
    });

    document.getElementById('examMarkReviewBtn').addEventListener('click', () => {
      if (!activeExam) return;
      activeExam.marked.add(activeExam.index);
      if (activeExam.index < activeExam.assessment.questions.length - 1) {
        activeExam.index += 1;
      }
      renderExamQuestion();
      renderExamPalette();
    });

    document.getElementById('examClearRespBtn').addEventListener('click', () => {
      if (!activeExam) return;
      const q = activeExam.assessment.questions[activeExam.index];
      delete activeExam.answers[q.id];
      activeExam.marked.delete(activeExam.index);
      renderExamQuestion();
      renderExamPalette();
    });

    document.getElementById('examSubmitTopBtn').addEventListener('click', () => submitActiveExam(false));
    document.getElementById('omrSubmitSheetBtn')?.addEventListener('click', () => submitActiveExam(false));
    const closeExamModal = () => {
      clearInterval(examInterval);
      activeExam = null;
      document.getElementById('examPdfFrame')?.removeAttribute('src');
      document.getElementById('examOmrBody')?.classList.add('hidden');
      document.getElementById('examOverlay').classList.add('hidden');
    };
    document.getElementById('examExitBtn').addEventListener('click', closeExamModal);
    document.getElementById('closeResultBtn').addEventListener('click', closeExamModal);

    // Unified Profile Tab (Student & Teacher)
    const headerAvatar = document.getElementById('sessionAvatarImg');
    if (headerAvatar) {
      headerAvatar.style.cursor = 'pointer';
      headerAvatar.addEventListener('click', () => {
        if (session && session.role !== 'master') switchView('profile');
      });
    }

    document.getElementById('profileSignOutBtn')?.addEventListener('click', leaveWorkspace);
    document.getElementById('profileSwitchBatchBtn')?.addEventListener('click', () => {
      if (!session || session.role !== 'student') return;
      const userObj = {
        provider: session.provider || 'email',
        access_token: session.access_token || null,
        user_id: session.user_id,
        full_name: session.full_name,
        email: session.email || ''
      };
      saveSession(null);
      showBatchJoinAfterLogin(userObj);
    });

    document.getElementById('profilePfpInput')?.addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const statsEl = document.getElementById('profilePfpStats');
      const saveBtn = document.getElementById('saveProfilePfpBtn');
      try {
        const res = await compressTinyAvatar(file);
        pendingProfileAvatarUrl = res.dataUrl;
        document.getElementById('profileAvatarPreview').src = res.dataUrl;
        if (statsEl) statsEl.textContent = `Compressed: ${res.originalKb} KB → ${res.compressedKb} KB`;
        if (saveBtn) saveBtn.disabled = false;
      } catch (err) {
        if (statsEl) statsEl.textContent = err.message;
      }
    });

    document.getElementById('saveProfilePfpBtn')?.addEventListener('click', async () => {
      if (!session || !pendingProfileAvatarUrl) return;
      if (session.role === 'teacher') {
        const t = db.teachers.find((item) => item.id === session.user_id);
        if (t) t.avatar_url = pendingProfileAvatarUrl;
      } else if (session.role === 'student') {
        const p = db.profiles.find((item) => item.id === session.user_id);
        if (p) p.avatar_url = pendingProfileAvatarUrl;
      }
      saveData();
      if (window.iParikshaSupabase && window.iParikshaSupabase.isEnabled()) {
        if (session.role === 'teacher' && session.passcode) {
          window.iParikshaSupabase.rpc('teacher_update_profile', {
            p_passcode: session.passcode,
            p_full_name: null,
            p_email: null,
            p_avatar_url: pendingProfileAvatarUrl
          }).catch(() => {});
        } else if (session.access_token) {
          window.iParikshaSupabase.updateUserAvatar(session.user_id, session.role, pendingProfileAvatarUrl, session.access_token).catch(() => {});
        }
      }
      pendingProfileAvatarUrl = null;
      renderAllViews();
      showToast('Profile photo saved.');
    });

    document.getElementById('removeProfilePfpBtn')?.addEventListener('click', async () => {
      if (!session) return;
      if (session.role === 'teacher') {
        const t = db.teachers.find((item) => item.id === session.user_id);
        if (t) t.avatar_url = '';
      } else if (session.role === 'student') {
        const p = db.profiles.find((item) => item.id === session.user_id);
        if (p) p.avatar_url = '';
      }
      pendingProfileAvatarUrl = null;
      saveData();
      if (window.iParikshaSupabase && window.iParikshaSupabase.isEnabled() && session.access_token) {
        window.iParikshaSupabase.updateUserAvatar(session.user_id, session.role, null, session.access_token).catch(() => {});
      }
      renderAllViews();
      showToast('Profile photo reset.');
    });

    document.getElementById('profileDetailsForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!session || session.role === 'master') return;
      const nextName = document.getElementById('profileFullNameInput').value.trim();
      const nextEmail = document.getElementById('profileEmailInput').value.trim().toLowerCase();
      const nextPassword = document.getElementById('profileNewPasswordInput')?.value || '';

      if (!nextName) {
        showToast('Name cannot be empty.');
        return;
      }

      session.full_name = nextName;
      if (nextEmail) session.email = nextEmail;
      saveSession(session);

      if (session.role === 'teacher') {
        const t = db.teachers.find((item) => item.id === session.user_id);
        if (t) {
          t.full_name = nextName;
          t.email = nextEmail;
        }
      } else {
        const p = db.profiles.find((item) => item.id === session.user_id);
        if (p) {
          p.full_name = nextName;
          if (nextEmail) p.email = nextEmail;
        }
        const acct = db.accounts.find((a) => a.id === session.user_id || (a.email === session.email && a.classroom_id === session.classroom_id));
        if (acct) {
          acct.full_name = nextName;
          if (nextEmail) acct.email = nextEmail;
          if (nextPassword && nextPassword.length >= 4) {
            acct.password = nextPassword;
          }
        }
      }

      saveData();
      if (window.iParikshaSupabase && window.iParikshaSupabase.isEnabled()) {
        if (session.role === 'teacher' && session.passcode) {
          window.iParikshaSupabase.rpc('teacher_update_profile', {
            p_passcode: session.passcode,
            p_full_name: nextName,
            p_email: nextEmail,
            p_avatar_url: null
          }).catch(() => {});
        } else if (session.access_token) {
          window.iParikshaSupabase.updateUserProfile(
            session.user_id,
            session.role,
            { full_name: nextName, ...(nextEmail ? { email: nextEmail } : {}) },
            session.access_token
          ).catch(() => {});
        }
      }
      renderAllViews();
      showToast('Profile updated.');
    });

    window.addEventListener('hashchange', () => {
      if (window.location.hash === '#admin' && session && (session.role === 'teacher' || session.role === 'master')) {
        switchView('admin');
      } else if (window.location.hash === '#master' && session && session.role === 'master') {
        switchView('master');
      }
    });
  }

  window.iParikshaApp = {
    getDB: () => db,
    saveDB: saveData,
    getSession: () => session,
    setSession: saveSession,
    getCurrentClassroom: currentClassroom,
    getTeacherAllowedClassrooms,
    populateLocationAndBatchDropdowns,
    applyCustomization,
    bindDownloadButtons,
    formatScheduleWindow,
    compressTinyAvatar,
    getAvatarUrlForUser,
    resolveBatchTeacher,
    resolveStudentEmail,
    buildMailtoUrl,
    sendDoubtEmailNotification,
    renderAllViews,
    enterWorkspace,
    showBatchJoinAfterLogin,
    showAuthError,
    switchView,
    showToast,
    esc
  };

  document.addEventListener('DOMContentLoaded', () => {
    applyCustomization();
    initAuthGate();
    bindEvents();
    tickClock();
    setInterval(tickClock, 1000);

    if (session) {
      const profile = session.role === 'student' ? db.profiles.find((p) => p.id === session.user_id) : null;
      if (profile && profile.is_banned) {
        saveSession(null);
      } else {
        enterWorkspace();
      }
    }
  });
})();
