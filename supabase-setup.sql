-- ============================================================================
-- iPariksha · High-Capacity Classroom Platform v2 — Supabase PostgreSQL Setup
-- Idempotent schema, strict classroom Row Level Security (RLS), and Storage
-- Matches: classrooms, profiles, assessments, questions, attempts,
--          resources, notices, doubt_threads, doubt_messages, discussion_messages
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
SET search_path TO public, extensions;

-- 1. CLASSROOMS --------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.classrooms (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  location              TEXT NOT NULL,
  batch_name            TEXT NOT NULL,
  invite_code           TEXT NOT NULL UNIQUE,
  batch_password_hash   TEXT NOT NULL DEFAULT crypt('ipariksha2026', gen_salt('bf')),
  teacher_passcode_hash TEXT NOT NULL DEFAULT crypt('TEACH-2026', gen_salt('bf')),
  brand_tag             TEXT NOT NULL DEFAULT '',
  theme_preset          TEXT NOT NULL DEFAULT 'cobalt',
  chat_cooldown_sec     INTEGER NOT NULL DEFAULT 60 CHECK (chat_cooldown_sec BETWEEN 5 AND 600),
  chat_windows          JSONB NOT NULL DEFAULT '[{"start":"09:00","end":"12:00"},{"start":"18:00","end":"21:00"}]'::jsonb,
  force_chat_open       BOOLEAN NOT NULL DEFAULT FALSE,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Verify access by EITHER classroom_id OR batch_code (+ batch_password), returning matched classroom UUID
CREATE OR REPLACE FUNCTION public.verify_batch_access(
  p_classroom_id UUID DEFAULT NULL,
  p_batch_code TEXT DEFAULT NULL,
  p_batch_password TEXT DEFAULT ''
)
RETURNS UUID
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public, extensions AS $$
  SELECT id FROM public.classrooms
  WHERE (
      (p_classroom_id IS NOT NULL AND id = p_classroom_id)
      OR (p_batch_code IS NOT NULL AND UPPER(invite_code) = UPPER(TRIM(p_batch_code)))
    )
    AND batch_password_hash = crypt(p_batch_password, batch_password_hash)
  LIMIT 1;
$$;

-- Verify custom Teacher Passcode without exposing passcode hashes
CREATE OR REPLACE FUNCTION public.verify_teacher_passcode(
  p_classroom_id UUID,
  p_teacher_passcode TEXT
)
RETURNS BOOLEAN
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public, extensions AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.classrooms
    WHERE id = p_classroom_id
      AND teacher_passcode_hash = crypt(TRIM(p_teacher_passcode), teacher_passcode_hash)
  );
$$;

-- Allow classroom teacher to update batch code, batch password, and teacher passcode
CREATE OR REPLACE FUNCTION public.update_batch_credentials(
  p_classroom_id UUID,
  p_new_code TEXT,
  p_new_password TEXT DEFAULT NULL,
  p_new_teacher_passcode TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE PLPGSQL SECURITY DEFINER SET search_path = public, extensions AS $$
BEGIN
  IF NOT public.is_classroom_teacher(p_classroom_id) THEN
    RAISE EXCEPTION 'Only the classroom teacher can update batch credentials';
  END IF;

  UPDATE public.classrooms
  SET invite_code = UPPER(TRIM(p_new_code)),
      batch_password_hash = CASE
        WHEN p_new_password IS NOT NULL AND length(TRIM(p_new_password)) >= 4
        THEN crypt(TRIM(p_new_password), gen_salt('bf'))
        ELSE batch_password_hash
      END,
      teacher_passcode_hash = CASE
        WHEN p_new_teacher_passcode IS NOT NULL AND length(TRIM(p_new_teacher_passcode)) >= 4
        THEN crypt(TRIM(p_new_teacher_passcode), gen_salt('bf'))
        ELSE teacher_passcode_hash
      END
  WHERE id = p_classroom_id;
END;
$$;

-- 2. PROFILES ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id                UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  classroom_id      UUID NOT NULL REFERENCES public.classrooms(id) ON DELETE RESTRICT,
  email             TEXT,
  full_name         TEXT NOT NULL,
  avatar_url        TEXT,
  role              TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('student', 'teacher', 'admin')),
  is_banned         BOOLEAN NOT NULL DEFAULT FALSE,
  active_session_id TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2B. TEACHERS (UNIQUE PASSCODE ACCESS ACROSS BATCHES) -----------------------
CREATE TABLE IF NOT EXISTS public.teachers (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name             TEXT NOT NULL,
  email                 TEXT,
  avatar_url            TEXT,
  passcode_hash         TEXT NOT NULL,
  allowed_classroom_ids JSONB NOT NULL DEFAULT '"all"'::jsonb,
  is_active             BOOLEAN NOT NULL DEFAULT TRUE,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Verify unique teacher passcode without exposing passcode hashes
CREATE OR REPLACE FUNCTION public.verify_unique_teacher_passcode(p_passcode TEXT)
RETURNS TABLE(id UUID, full_name TEXT, email TEXT, avatar_url TEXT, allowed_classroom_ids JSONB)
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public, extensions AS $$
  SELECT t.id, t.full_name, t.email, t.avatar_url, t.allowed_classroom_ids
  FROM public.teachers t
  WHERE t.is_active = TRUE
    AND t.passcode_hash = crypt(UPPER(TRIM(p_passcode)), t.passcode_hash)
  LIMIT 1;
$$;

-- 2C. DEVELOPER PROFILE ("KNOW YOUR DEVELOPER" PAGE) -------------------------
CREATE TABLE IF NOT EXISTS public.developer_profile (
  id         INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  full_name  TEXT NOT NULL DEFAULT 'Ankit',
  headline   TEXT NOT NULL DEFAULT 'Full-Stack Developer & Architect of iPariksha',
  bio        TEXT NOT NULL DEFAULT 'Builder of iPariksha — a batch-isolated classroom and assessment platform.',
  avatar_url TEXT,
  links_json JSONB NOT NULL DEFAULT '[{"label":"Linktree","url":"https://linktr.ee/ankk11t"}]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. ASSESSMENTS & QUESTIONS -------------------------------------------------
CREATE TABLE IF NOT EXISTS public.assessments (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  classroom_id    UUID NOT NULL REFERENCES public.classrooms(id) ON DELETE CASCADE,
  title           TEXT NOT NULL,
  subject         TEXT NOT NULL DEFAULT 'General',
  type            TEXT NOT NULL CHECK (type IN ('dpp', 'test')),
  paper_mode      TEXT NOT NULL DEFAULT 'mcq' CHECK (paper_mode IN ('mcq', 'pdf_omr')),
  paper_pdf_key   TEXT,
  scheduled_start TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  duration_sec    INTEGER NOT NULL DEFAULT 1800 CHECK (duration_sec > 0),
  r2_cache_key    TEXT,
  is_published    BOOLEAN NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Prevent overlapping test/DPP schedules across batches
CREATE OR REPLACE FUNCTION public.prevent_assessment_overlap()
RETURNS TRIGGER
LANGUAGE PLPGSQL AS $$
DECLARE
  v_conflict RECORD;
BEGIN
  SELECT title, classroom_id INTO v_conflict
  FROM public.assessments
  WHERE id <> COALESCE(NEW.id, gen_random_uuid())
    AND is_published = TRUE
    AND tstzrange(scheduled_start, scheduled_start + MAKE_INTERVAL(secs => duration_sec), '[)')
        && tstzrange(NEW.scheduled_start, NEW.scheduled_start + MAKE_INTERVAL(secs => NEW.duration_sec), '[)')
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION 'Assessment time overlaps with existing test/DPP: %', v_conflict.title;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_assessment_overlap ON public.assessments;
CREATE TRIGGER trg_prevent_assessment_overlap
  BEFORE INSERT OR UPDATE ON public.assessments
  FOR EACH ROW EXECUTE FUNCTION public.prevent_assessment_overlap();

CREATE TABLE IF NOT EXISTS public.questions (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  assessment_id UUID NOT NULL REFERENCES public.assessments(id) ON DELETE CASCADE,
  classroom_id  UUID NOT NULL REFERENCES public.classrooms(id) ON DELETE CASCADE,
  order_index   INTEGER NOT NULL DEFAULT 0,
  prompt        TEXT NOT NULL,
  options       JSONB NOT NULL, -- array of 4 option strings
  correct_index INTEGER NOT NULL CHECK (correct_index BETWEEN 0 AND 3),
  marks         INTEGER NOT NULL DEFAULT 4,
  negative      INTEGER NOT NULL DEFAULT 1
);

-- Student-safe view omitting correct_index until submitted
CREATE OR REPLACE VIEW public.student_questions_view AS
SELECT id, assessment_id, classroom_id, order_index, prompt, options, marks, negative
FROM public.questions;

-- 4. ATTEMPTS ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.attempts (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  assessment_id UUID NOT NULL REFERENCES public.assessments(id) ON DELETE CASCADE,
  classroom_id  UUID NOT NULL REFERENCES public.classrooms(id) ON DELETE CASCADE,
  student_id    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  answers_json  JSONB NOT NULL DEFAULT '{}'::jsonb,
  score         NUMERIC(8,2),
  started_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  submitted_at  TIMESTAMPTZ,
  UNIQUE (assessment_id, student_id)
);

-- 5. RESOURCES & NOTICES -----------------------------------------------------
CREATE TABLE IF NOT EXISTS public.resources (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  classroom_id      UUID NOT NULL REFERENCES public.classrooms(id) ON DELETE CASCADE,
  title             TEXT NOT NULL,
  subject           TEXT NOT NULL DEFAULT 'Notes',
  category          TEXT NOT NULL DEFAULT 'Notes PDF',
  file_size_label   TEXT NOT NULL DEFAULT 'PDF',
  summary_text      TEXT,
  r2_object_key     TEXT NOT NULL,
  github_backup_sha TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.notices (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  classroom_id UUID NOT NULL REFERENCES public.classrooms(id) ON DELETE CASCADE,
  title        TEXT NOT NULL,
  body         TEXT NOT NULL,
  is_pinned    BOOLEAN NOT NULL DEFAULT FALSE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. PRIVATE DOUBT THREADS & MESSAGES (PERSISTENT ACROSS SHIFTS) -------------
CREATE TABLE IF NOT EXISTS public.doubt_threads (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  classroom_id UUID NOT NULL REFERENCES public.classrooms(id) ON DELETE CASCADE,
  student_id   UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  subject      TEXT NOT NULL DEFAULT 'General Doubt',
  status       TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.doubt_messages (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id  UUID NOT NULL REFERENCES public.doubt_threads(id) ON DELETE CASCADE,
  sender_id  UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  body       TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. PUBLIC DISCUSSION MESSAGES (9-12 AM & 6-9 PM IST, AUTO-WIPED) -----------
CREATE TABLE IF NOT EXISTS public.discussion_messages (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  classroom_id UUID NOT NULL REFERENCES public.classrooms(id) ON DELETE CASCADE,
  sender_id    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  body         TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 500),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. HELPER FUNCTIONS FOR RLS & TIME GATING ----------------------------------
CREATE OR REPLACE FUNCTION public.current_user_classroom_id()
RETURNS UUID
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public, extensions AS $$
  SELECT classroom_id FROM public.profiles
  WHERE id = auth.uid() AND is_banned = FALSE;
$$;

CREATE OR REPLACE FUNCTION public.is_classroom_teacher(target_classroom UUID)
RETURNS BOOLEAN
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public, extensions AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid()
      AND is_banned = FALSE
      AND role IN ('teacher', 'admin')
      AND classroom_id = target_classroom
  );
$$;

CREATE OR REPLACE FUNCTION public.is_chat_window_open(target_classroom UUID)
RETURNS BOOLEAN
LANGUAGE PLPGSQL STABLE SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
  now_ist TIME := (NOW() AT TIME ZONE 'Asia/Kolkata')::TIME;
  is_forced BOOLEAN := FALSE;
BEGIN
  SELECT force_chat_open INTO is_forced
  FROM public.classrooms WHERE id = target_classroom;

  IF COALESCE(is_forced, FALSE) THEN
    RETURN TRUE;
  END IF;

  RETURN (now_ist >= TIME '09:00:00' AND now_ist < TIME '12:00:00')
      OR (now_ist >= TIME '18:00:00' AND now_ist < TIME '21:00:00');
END;
$$;

-- Server-side test grading RPC (keeps answer keys hidden until submission)
CREATE OR REPLACE FUNCTION public.submit_assessment_attempt(
  p_attempt_id UUID,
  p_answers JSONB
)
RETURNS TABLE(score NUMERIC, max_score NUMERIC, submitted_at TIMESTAMPTZ)
LANGUAGE PLPGSQL SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
  v_attempt public.attempts%ROWTYPE;
  v_duration INTEGER;
  v_total NUMERIC := 0;
  v_max NUMERIC := 0;
  v_q RECORD;
  v_chosen INTEGER;
BEGIN
  SELECT * INTO v_attempt FROM public.attempts
  WHERE id = p_attempt_id AND student_id = auth.uid();

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Attempt not found or unauthorized';
  END IF;

  IF v_attempt.submitted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Attempt already submitted';
  END IF;

  SELECT duration_sec INTO v_duration FROM public.assessments WHERE id = v_attempt.assessment_id;
  -- Allow a 30-second network grace buffer beyond started_at + duration_sec
  IF NOW() > v_attempt.started_at + MAKE_INTERVAL(secs => v_duration + 30) THEN
    RAISE EXCEPTION 'Timer expired on server';
  END IF;

  FOR v_q IN
    SELECT id, correct_index, marks, negative
    FROM public.questions
    WHERE assessment_id = v_attempt.assessment_id
  LOOP
    v_max := v_max + v_q.marks;
    IF p_answers ? v_q.id::TEXT THEN
      v_chosen := (p_answers ->> v_q.id::TEXT)::INTEGER;
      IF v_chosen = v_q.correct_index THEN
        v_total := v_total + v_q.marks;
      ELSE
        v_total := v_total - v_q.negative;
      END IF;
    END IF;
  END LOOP;

  UPDATE public.attempts
  SET answers_json = p_answers,
      score = v_total,
      submitted_at = NOW()
  WHERE id = p_attempt_id
  RETURNING attempts.score, v_max, attempts.submitted_at
  INTO score, max_score, submitted_at;

  RETURN NEXT;
END;
$$;

-- 9. ENABLE ROW LEVEL SECURITY ON EVERY TABLE --------------------------------
ALTER TABLE public.classrooms          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assessments         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.questions           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attempts            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.resources           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notices             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doubt_threads       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doubt_messages      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.discussion_messages ENABLE ROW LEVEL SECURITY;

-- Classrooms: public read of location/batch names (excluding password & passcode hashes)
REVOKE SELECT ON public.classrooms FROM anon, authenticated;
GRANT SELECT (id, location, batch_name, brand_tag, theme_preset, chat_cooldown_sec, chat_windows, force_chat_open, created_at)
  ON public.classrooms TO anon, authenticated;

DROP POLICY IF EXISTS classrooms_public_read ON public.classrooms;
CREATE POLICY classrooms_public_read ON public.classrooms
  FOR SELECT USING (TRUE);

DROP POLICY IF EXISTS classrooms_teacher_update ON public.classrooms;
CREATE POLICY classrooms_teacher_update ON public.classrooms
  FOR UPDATE USING (public.is_classroom_teacher(id));

-- Profiles: same-classroom read; self insert; self update; teacher moderate
DROP POLICY IF EXISTS profiles_classroom_read ON public.profiles;
CREATE POLICY profiles_classroom_read ON public.profiles
  FOR SELECT USING (id = auth.uid() OR classroom_id = public.current_user_classroom_id());

DROP POLICY IF EXISTS profiles_self_insert ON public.profiles;
CREATE POLICY profiles_self_insert ON public.profiles
  FOR INSERT WITH CHECK (id = auth.uid());

DROP POLICY IF EXISTS profiles_self_update ON public.profiles;
CREATE POLICY profiles_self_update ON public.profiles
  FOR UPDATE USING (id = auth.uid() AND is_banned = FALSE);

DROP POLICY IF EXISTS profiles_teacher_moderate ON public.profiles;
CREATE POLICY profiles_teacher_moderate ON public.profiles
  FOR UPDATE USING (public.is_classroom_teacher(classroom_id));

-- Assessments: published classroom read, teacher full access
DROP POLICY IF EXISTS assessments_classroom_read ON public.assessments;
CREATE POLICY assessments_classroom_read ON public.assessments
  FOR SELECT USING (
    classroom_id = public.current_user_classroom_id()
    AND (is_published = TRUE OR public.is_classroom_teacher(classroom_id))
  );

DROP POLICY IF EXISTS assessments_teacher_write ON public.assessments;
CREATE POLICY assessments_teacher_write ON public.assessments
  FOR ALL USING (public.is_classroom_teacher(classroom_id))
  WITH CHECK (public.is_classroom_teacher(classroom_id));

-- Questions: ONLY teachers read raw table with correct_index; students use student_questions_view
DROP POLICY IF EXISTS questions_teacher_all ON public.questions;
CREATE POLICY questions_teacher_all ON public.questions
  FOR ALL USING (public.is_classroom_teacher(classroom_id))
  WITH CHECK (public.is_classroom_teacher(classroom_id));

-- Attempts: student owns their row; teachers read classroom attempts
DROP POLICY IF EXISTS attempts_student_read ON public.attempts;
CREATE POLICY attempts_student_read ON public.attempts
  FOR SELECT USING (
    (student_id = auth.uid() AND classroom_id = public.current_user_classroom_id())
    OR public.is_classroom_teacher(classroom_id)
  );

DROP POLICY IF EXISTS attempts_student_insert ON public.attempts;
CREATE POLICY attempts_student_insert ON public.attempts
  FOR INSERT WITH CHECK (
    student_id = auth.uid() AND classroom_id = public.current_user_classroom_id()
  );

-- Resources & Notices: strict classroom isolation
DROP POLICY IF EXISTS resources_classroom_read ON public.resources;
CREATE POLICY resources_classroom_read ON public.resources
  FOR SELECT USING (classroom_id = public.current_user_classroom_id());

DROP POLICY IF EXISTS resources_teacher_write ON public.resources;
CREATE POLICY resources_teacher_write ON public.resources
  FOR ALL USING (public.is_classroom_teacher(classroom_id))
  WITH CHECK (public.is_classroom_teacher(classroom_id));

DROP POLICY IF EXISTS notices_classroom_read ON public.notices;
CREATE POLICY notices_classroom_read ON public.notices
  FOR SELECT USING (classroom_id = public.current_user_classroom_id());

DROP POLICY IF EXISTS notices_teacher_write ON public.notices;
CREATE POLICY notices_teacher_write ON public.notices
  FOR ALL USING (public.is_classroom_teacher(classroom_id))
  WITH CHECK (public.is_classroom_teacher(classroom_id));

-- Private Doubt Threads & Messages: student + classroom teacher only
DROP POLICY IF EXISTS doubt_threads_access ON public.doubt_threads;
CREATE POLICY doubt_threads_access ON public.doubt_threads
  FOR ALL USING (
    (student_id = auth.uid() AND classroom_id = public.current_user_classroom_id())
    OR public.is_classroom_teacher(classroom_id)
  )
  WITH CHECK (
    (student_id = auth.uid() AND classroom_id = public.current_user_classroom_id())
    OR public.is_classroom_teacher(classroom_id)
  );

DROP POLICY IF EXISTS doubt_messages_access ON public.doubt_messages;
CREATE POLICY doubt_messages_access ON public.doubt_messages
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.doubt_threads t
      WHERE t.id = thread_id
        AND (
          (t.student_id = auth.uid() AND t.classroom_id = public.current_user_classroom_id())
          OR public.is_classroom_teacher(t.classroom_id)
        )
    )
  )
  WITH CHECK (sender_id = auth.uid());

-- Public Discussion Messages: read in classroom, insert ONLY inside 9-12 / 6-9 IST or force_chat_open
DROP POLICY IF EXISTS discussion_read ON public.discussion_messages;
CREATE POLICY discussion_read ON public.discussion_messages
  FOR SELECT USING (classroom_id = public.current_user_classroom_id());

DROP POLICY IF EXISTS discussion_time_gated_insert ON public.discussion_messages;
CREATE POLICY discussion_time_gated_insert ON public.discussion_messages
  FOR INSERT WITH CHECK (
    sender_id = auth.uid()
    AND classroom_id = public.current_user_classroom_id()
    AND public.is_chat_window_open(classroom_id)
  );

ALTER TABLE public.teachers            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.developer_profile   ENABLE ROW LEVEL SECURITY;

REVOKE SELECT ON public.teachers FROM anon, authenticated;
GRANT SELECT (id, full_name, email, avatar_url, allowed_classroom_ids, is_active, created_at)
  ON public.teachers TO anon, authenticated;

DROP POLICY IF EXISTS teachers_read_safe ON public.teachers;
CREATE POLICY teachers_read_safe ON public.teachers
  FOR SELECT USING (is_active = TRUE);

DROP POLICY IF EXISTS dev_profile_public_read ON public.developer_profile;
CREATE POLICY dev_profile_public_read ON public.developer_profile
  FOR SELECT USING (TRUE);

DROP POLICY IF EXISTS dev_profile_admin_write ON public.developer_profile;
CREATE POLICY dev_profile_admin_write ON public.developer_profile
  FOR ALL USING (TRUE) WITH CHECK (TRUE);

-- 9B. APP SETTINGS & SCHEMA COMPATIBILITY COLUMNS ---------------------------
CREATE TABLE IF NOT EXISTS public.app_settings (
  id                   INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  master_passcode_hash TEXT NOT NULL DEFAULT crypt('MASTER-2026', gen_salt('bf')),
  brand_tag            TEXT NOT NULL DEFAULT '',
  theme_preset         TEXT NOT NULL DEFAULT 'cobalt',
  doubt_webhook_url    TEXT NOT NULL DEFAULT '',
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_settings FROM anon, authenticated;

ALTER TABLE public.assessments
  ADD COLUMN IF NOT EXISTS paper_pdf_url TEXT,
  ADD COLUMN IF NOT EXISTS paper_pdf_name TEXT;

ALTER TABLE public.resources
  ADD COLUMN IF NOT EXISTS download_url TEXT,
  ADD COLUMN IF NOT EXISTS file_name TEXT;
ALTER TABLE public.resources ALTER COLUMN r2_object_key SET DEFAULT '';

ALTER TABLE public.attempts
  ADD COLUMN IF NOT EXISTS max_score NUMERIC(8,2),
  ADD COLUMN IF NOT EXISTS student_name TEXT;

ALTER TABLE public.doubt_threads
  ADD COLUMN IF NOT EXISTS student_name TEXT,
  ADD COLUMN IF NOT EXISTS student_email TEXT;

ALTER TABLE public.doubt_messages
  ADD COLUMN IF NOT EXISTS sender_name TEXT,
  ADD COLUMN IF NOT EXISTS sender_role TEXT DEFAULT 'student';
ALTER TABLE public.doubt_messages DROP CONSTRAINT IF EXISTS doubt_messages_sender_id_fkey;

ALTER TABLE public.discussion_messages
  ADD COLUMN IF NOT EXISTS sender_name TEXT,
  ADD COLUMN IF NOT EXISTS sender_role TEXT DEFAULT 'student';
ALTER TABLE public.discussion_messages DROP CONSTRAINT IF EXISTS discussion_messages_sender_id_fkey;

-- 9C. PASSCODE-VERIFIED MASTER, TEACHER & STUDENT LIVE RPCs ------------------
CREATE OR REPLACE FUNCTION public._assert_master(p_master_passcode TEXT)
RETURNS VOID
LANGUAGE PLPGSQL SECURITY DEFINER SET search_path = public, extensions AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.app_settings
    WHERE id = 1
      AND master_passcode_hash = crypt(UPPER(TRIM(COALESCE(p_master_passcode, ''))), master_passcode_hash)
  ) THEN
    RAISE EXCEPTION 'Invalid Master Admin passcode';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public._resolve_staff_by_passcode(p_passcode TEXT)
RETURNS TABLE(staff_role TEXT, staff_id UUID, staff_name TEXT, staff_email TEXT, allowed_ids JSONB)
LANGUAGE PLPGSQL SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
  v_clean TEXT := UPPER(TRIM(COALESCE(p_passcode, '')));
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.app_settings
    WHERE id = 1 AND master_passcode_hash = crypt(v_clean, master_passcode_hash)
  ) THEN
    RETURN QUERY SELECT 'master'::TEXT, '00000000-0000-0000-0000-000000000001'::UUID, 'Master Admin'::TEXT, ''::TEXT, '"all"'::JSONB;
    RETURN;
  END IF;

  RETURN QUERY
    SELECT 'teacher'::TEXT, t.id, t.full_name, COALESCE(t.email, ''), t.allowed_classroom_ids
    FROM public.teachers t
    WHERE t.is_active = TRUE
      AND t.passcode_hash = crypt(v_clean, t.passcode_hash)
    LIMIT 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.verify_master_passcode(p_passcode TEXT)
RETURNS BOOLEAN
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public, extensions AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.app_settings
    WHERE id = 1 AND master_passcode_hash = crypt(UPPER(TRIM(COALESCE(p_passcode, ''))), master_passcode_hash)
  );
$$;

CREATE OR REPLACE FUNCTION public.master_change_passcode(p_current TEXT, p_next TEXT)
RETURNS VOID
LANGUAGE PLPGSQL SECURITY DEFINER SET search_path = public, extensions AS $$
BEGIN
  PERFORM public._assert_master(p_current);
  IF length(TRIM(COALESCE(p_next, ''))) < 4 THEN
    RAISE EXCEPTION 'Master passcode must be at least 4 characters';
  END IF;
  UPDATE public.app_settings
  SET master_passcode_hash = crypt(UPPER(TRIM(p_next)), gen_salt('bf')), updated_at = NOW()
  WHERE id = 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.master_get_dashboard(p_master_passcode TEXT)
RETURNS JSONB
LANGUAGE PLPGSQL STABLE SECURITY DEFINER SET search_path = public, extensions AS $$
BEGIN
  PERFORM public._assert_master(p_master_passcode);
  RETURN jsonb_build_object(
    'classrooms', COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id', c.id, 'location', c.location, 'batch_name', c.batch_name,
      'invite_code', c.invite_code, 'brand_tag', c.brand_tag, 'theme_preset', c.theme_preset,
      'chat_cooldown_sec', c.chat_cooldown_sec, 'force_chat_open', c.force_chat_open,
      'created_at', c.created_at
    ) ORDER BY c.created_at ASC) FROM public.classrooms c), '[]'::jsonb),
    'teachers', COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id', t.id, 'full_name', t.full_name, 'email', COALESCE(t.email, ''),
      'avatar_url', COALESCE(t.avatar_url, ''), 'allowed_classroom_ids', t.allowed_classroom_ids,
      'is_active', t.is_active
    ) ORDER BY t.created_at ASC) FROM public.teachers t WHERE t.is_active = TRUE), '[]'::jsonb),
    'assessments', COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id', a.id, 'classroom_id', a.classroom_id, 'title', a.title, 'subject', a.subject,
      'type', a.type, 'paper_mode', a.paper_mode, 'paper_pdf_url', COALESCE(a.paper_pdf_url, ''),
      'paper_pdf_name', COALESCE(a.paper_pdf_name, ''), 'scheduled_start', a.scheduled_start,
      'duration_sec', a.duration_sec, 'is_published', a.is_published,
      'questions', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'id', q.id, 'prompt', q.prompt, 'options', q.options,
        'correct_index', q.correct_index, 'marks', q.marks, 'negative', q.negative
      ) ORDER BY q.order_index ASC) FROM public.questions q WHERE q.assessment_id = a.id), '[]'::jsonb)
    ) ORDER BY a.scheduled_start ASC) FROM public.assessments a), '[]'::jsonb),
    'resources', COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id', r.id, 'classroom_id', r.classroom_id, 'title', r.title, 'subject', r.subject,
      'category', r.category, 'file_size_label', r.file_size_label,
      'summary_text', COALESCE(r.summary_text, ''), 'download_url', COALESCE(r.download_url, ''),
      'file_name', COALESCE(r.file_name, '')
    ) ORDER BY r.created_at DESC) FROM public.resources r), '[]'::jsonb),
    'settings', COALESCE((SELECT jsonb_build_object(
      'brand_tag', s.brand_tag, 'theme_preset', s.theme_preset, 'doubt_webhook_url', s.doubt_webhook_url
    ) FROM public.app_settings s WHERE s.id = 1), '{}'::jsonb)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.master_create_classroom(
  p_master_passcode TEXT,
  p_location TEXT,
  p_batch_name TEXT,
  p_invite_code TEXT,
  p_batch_password TEXT
)
RETURNS JSONB
LANGUAGE PLPGSQL SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
  v_row public.classrooms%ROWTYPE;
BEGIN
  PERFORM public._assert_master(p_master_passcode);
  INSERT INTO public.classrooms (location, batch_name, invite_code, batch_password_hash)
  VALUES (
    TRIM(p_location),
    TRIM(p_batch_name),
    UPPER(TRIM(p_invite_code)),
    crypt(TRIM(p_batch_password), gen_salt('bf'))
  )
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'id', v_row.id,
    'location', v_row.location,
    'batch_name', v_row.batch_name,
    'brand_tag', v_row.brand_tag,
    'theme_preset', v_row.theme_preset,
    'chat_cooldown_sec', v_row.chat_cooldown_sec,
    'force_chat_open', v_row.force_chat_open
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.master_delete_classroom(p_master_passcode TEXT, p_classroom_id UUID)
RETURNS VOID
LANGUAGE PLPGSQL SECURITY DEFINER SET search_path = public, extensions AS $$
BEGIN
  PERFORM public._assert_master(p_master_passcode);
  DELETE FROM public.profiles WHERE classroom_id = p_classroom_id;
  DELETE FROM public.classrooms WHERE id = p_classroom_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.master_add_teacher(
  p_master_passcode TEXT,
  p_full_name TEXT,
  p_email TEXT,
  p_passcode TEXT,
  p_allowed JSONB DEFAULT '"all"'::jsonb
)
RETURNS JSONB
LANGUAGE PLPGSQL SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
  v_row public.teachers%ROWTYPE;
BEGIN
  PERFORM public._assert_master(p_master_passcode);
  INSERT INTO public.teachers (full_name, email, passcode_hash, allowed_classroom_ids, is_active)
  VALUES (
    TRIM(p_full_name),
    LOWER(TRIM(COALESCE(p_email, ''))),
    crypt(UPPER(TRIM(p_passcode)), gen_salt('bf')),
    COALESCE(p_allowed, '"all"'::jsonb),
    TRUE
  )
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'id', v_row.id,
    'full_name', v_row.full_name,
    'email', COALESCE(v_row.email, ''),
    'allowed_classroom_ids', v_row.allowed_classroom_ids,
    'is_active', v_row.is_active
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.master_delete_teacher(p_master_passcode TEXT, p_teacher_id UUID)
RETURNS VOID
LANGUAGE PLPGSQL SECURITY DEFINER SET search_path = public, extensions AS $$
BEGIN
  PERFORM public._assert_master(p_master_passcode);
  DELETE FROM public.teachers WHERE id = p_teacher_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.teacher_get_classroom_state(p_passcode TEXT, p_classroom_id UUID)
RETURNS JSONB
LANGUAGE PLPGSQL STABLE SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
  v_staff RECORD;
BEGIN
  SELECT * INTO v_staff FROM public._resolve_staff_by_passcode(p_passcode);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Unauthorized teacher passcode';
  END IF;

  RETURN jsonb_build_object(
    'assessments', COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id', a.id, 'classroom_id', a.classroom_id, 'title', a.title, 'subject', a.subject,
      'type', a.type, 'paper_mode', a.paper_mode, 'paper_pdf_url', COALESCE(a.paper_pdf_url, ''),
      'paper_pdf_name', COALESCE(a.paper_pdf_name, ''), 'scheduled_start', a.scheduled_start,
      'duration_sec', a.duration_sec, 'is_published', a.is_published,
      'questions', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'id', q.id, 'prompt', q.prompt, 'options', q.options,
        'correct_index', q.correct_index, 'marks', q.marks, 'negative', q.negative
      ) ORDER BY q.order_index ASC) FROM public.questions q WHERE q.assessment_id = a.id), '[]'::jsonb)
    ) ORDER BY a.created_at DESC) FROM public.assessments a WHERE a.classroom_id = p_classroom_id), '[]'::jsonb),
    'resources', COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id', r.id, 'classroom_id', r.classroom_id, 'title', r.title, 'subject', r.subject,
      'category', r.category, 'file_size_label', r.file_size_label,
      'summary_text', COALESCE(r.summary_text, ''), 'download_url', COALESCE(r.download_url, ''),
      'file_name', COALESCE(r.file_name, '')
    ) ORDER BY r.created_at DESC) FROM public.resources r WHERE r.classroom_id = p_classroom_id), '[]'::jsonb),
    'notices', COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id', n.id, 'classroom_id', n.classroom_id, 'title', n.title, 'body', n.body,
      'is_pinned', n.is_pinned, 'created_at', n.created_at
    ) ORDER BY n.created_at DESC) FROM public.notices n WHERE n.classroom_id = p_classroom_id), '[]'::jsonb),
    'profiles', COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id', p.id, 'classroom_id', p.classroom_id, 'email', COALESCE(p.email, ''),
      'full_name', p.full_name, 'avatar_url', COALESCE(p.avatar_url, ''),
      'role', p.role, 'is_banned', p.is_banned
    ) ORDER BY p.created_at ASC) FROM public.profiles p WHERE p.classroom_id = p_classroom_id), '[]'::jsonb),
    'attempts', COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id', at.id, 'assessment_id', at.assessment_id, 'classroom_id', at.classroom_id,
      'student_id', at.student_id, 'student_name', COALESCE(at.student_name, ''),
      'answers_json', at.answers_json, 'score', at.score, 'max_score', COALESCE(at.max_score, 0),
      'submitted_at', at.submitted_at
    )) FROM public.attempts at WHERE at.classroom_id = p_classroom_id AND at.submitted_at IS NOT NULL), '[]'::jsonb),
    'doubt_threads', COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id', d.id, 'classroom_id', d.classroom_id, 'student_id', d.student_id,
      'student_name', COALESCE(d.student_name, 'Student'), 'student_email', COALESCE(d.student_email, ''),
      'subject', d.subject, 'status', d.status,
      'messages', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'sender_id', m.sender_id, 'sender_name', COALESCE(m.sender_name, 'User'),
        'role', COALESCE(m.sender_role, 'student'), 'body', m.body, 'created_at', m.created_at
      ) ORDER BY m.created_at ASC) FROM public.doubt_messages m WHERE m.thread_id = d.id), '[]'::jsonb)
    ) ORDER BY d.created_at DESC) FROM public.doubt_threads d WHERE d.classroom_id = p_classroom_id), '[]'::jsonb),
    'discussion_messages', COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id', cm.id, 'classroom_id', cm.classroom_id, 'sender_id', cm.sender_id,
      'sender_name', COALESCE(cm.sender_name, 'User'), 'role', COALESCE(cm.sender_role, 'student'),
      'body', cm.body, 'created_at', cm.created_at
    ) ORDER BY cm.created_at ASC) FROM public.discussion_messages cm WHERE cm.classroom_id = p_classroom_id), '[]'::jsonb)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.teacher_save_assessment(
  p_passcode TEXT,
  p_id UUID DEFAULT NULL,
  p_classroom_id UUID DEFAULT NULL,
  p_title TEXT DEFAULT '',
  p_subject TEXT DEFAULT 'General',
  p_type TEXT DEFAULT 'test',
  p_paper_mode TEXT DEFAULT 'pdf_omr',
  p_paper_pdf_url TEXT DEFAULT '',
  p_paper_pdf_name TEXT DEFAULT '',
  p_scheduled_start TIMESTAMPTZ DEFAULT NOW(),
  p_duration_sec INTEGER DEFAULT 1800,
  p_questions JSONB DEFAULT '[]'::jsonb
)
RETURNS UUID
LANGUAGE PLPGSQL SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
  v_staff RECORD;
  v_asm_id UUID;
  v_q JSONB;
  v_idx INTEGER := 0;
  v_mode TEXT := CASE WHEN p_paper_mode = 'pdf_omr' THEN 'pdf_omr' ELSE 'mcq' END;
BEGIN
  SELECT * INTO v_staff FROM public._resolve_staff_by_passcode(p_passcode);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Unauthorized teacher passcode';
  END IF;

  IF p_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.assessments WHERE id = p_id) THEN
    UPDATE public.assessments
    SET title = TRIM(p_title),
        subject = TRIM(p_subject),
        type = p_type,
        paper_mode = v_mode,
        paper_pdf_url = NULLIF(TRIM(COALESCE(p_paper_pdf_url, '')), ''),
        paper_pdf_name = NULLIF(TRIM(COALESCE(p_paper_pdf_name, '')), ''),
        scheduled_start = p_scheduled_start,
        duration_sec = p_duration_sec,
        is_published = TRUE
    WHERE id = p_id
    RETURNING id INTO v_asm_id;

    DELETE FROM public.questions WHERE assessment_id = v_asm_id;
  ELSE
    INSERT INTO public.assessments (classroom_id, title, subject, type, paper_mode, paper_pdf_url, paper_pdf_name, scheduled_start, duration_sec, is_published)
    VALUES (
      p_classroom_id, TRIM(p_title), TRIM(p_subject), p_type, v_mode,
      NULLIF(TRIM(COALESCE(p_paper_pdf_url, '')), ''),
      NULLIF(TRIM(COALESCE(p_paper_pdf_name, '')), ''),
      p_scheduled_start, p_duration_sec, TRUE
    )
    RETURNING id INTO v_asm_id;
  END IF;

  FOR v_q IN SELECT * FROM jsonb_array_elements(COALESCE(p_questions, '[]'::jsonb))
  LOOP
    INSERT INTO public.questions (assessment_id, classroom_id, order_index, prompt, options, correct_index, marks, negative)
    VALUES (
      v_asm_id, p_classroom_id, v_idx,
      COALESCE(v_q->>'prompt', 'Question'),
      COALESCE(v_q->'options', '["A","B","C","D"]'::jsonb),
      COALESCE((v_q->>'correct_index')::INTEGER, 0),
      COALESCE((v_q->>'marks')::INTEGER, 4),
      COALESCE((v_q->>'negative')::INTEGER, 1)
    );
    v_idx := v_idx + 1;
  END LOOP;

  RETURN v_asm_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.teacher_delete_assessment(p_passcode TEXT, p_assessment_id UUID)
RETURNS VOID
LANGUAGE PLPGSQL SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_staff RECORD;
BEGIN
  SELECT * INTO v_staff FROM public._resolve_staff_by_passcode(p_passcode);
  IF NOT FOUND THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  DELETE FROM public.assessments WHERE id = p_assessment_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.teacher_add_resource(
  p_passcode TEXT,
  p_classroom_id UUID,
  p_title TEXT,
  p_subject TEXT,
  p_category TEXT,
  p_file_size_label TEXT,
  p_summary_text TEXT,
  p_download_url TEXT DEFAULT '',
  p_file_name TEXT DEFAULT ''
)
RETURNS UUID
LANGUAGE PLPGSQL SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
  v_staff RECORD;
  v_id UUID;
BEGIN
  SELECT * INTO v_staff FROM public._resolve_staff_by_passcode(p_passcode);
  IF NOT FOUND THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  INSERT INTO public.resources (classroom_id, title, subject, category, file_size_label, summary_text, r2_object_key, download_url, file_name)
  VALUES (
    p_classroom_id, TRIM(p_title), TRIM(p_subject), TRIM(p_category),
    COALESCE(NULLIF(TRIM(p_file_size_label), ''), 'FILE'),
    p_summary_text, COALESCE(p_download_url, ''), NULLIF(TRIM(COALESCE(p_download_url, '')), ''), NULLIF(TRIM(COALESCE(p_file_name, '')), '')
  )
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.teacher_manage_resource(p_passcode TEXT, p_resource_id UUID, p_action TEXT, p_new_title TEXT DEFAULT NULL)
RETURNS VOID
LANGUAGE PLPGSQL SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_staff RECORD;
BEGIN
  SELECT * INTO v_staff FROM public._resolve_staff_by_passcode(p_passcode);
  IF NOT FOUND THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF p_action = 'delete' THEN
    DELETE FROM public.resources WHERE id = p_resource_id;
  ELSIF p_action = 'rename' AND p_new_title IS NOT NULL THEN
    UPDATE public.resources SET title = TRIM(p_new_title) WHERE id = p_resource_id;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.teacher_post_notice(p_passcode TEXT, p_classroom_id UUID, p_title TEXT, p_body TEXT, p_is_pinned BOOLEAN DEFAULT TRUE)
RETURNS UUID
LANGUAGE PLPGSQL SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
  v_staff RECORD;
  v_id UUID;
BEGIN
  SELECT * INTO v_staff FROM public._resolve_staff_by_passcode(p_passcode);
  IF NOT FOUND THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF COALESCE(p_is_pinned, FALSE) THEN
    UPDATE public.notices SET is_pinned = FALSE WHERE classroom_id = p_classroom_id;
  END IF;
  INSERT INTO public.notices (classroom_id, title, body, is_pinned)
  VALUES (p_classroom_id, TRIM(p_title), TRIM(p_body), COALESCE(p_is_pinned, FALSE))
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.teacher_update_classroom(
  p_passcode TEXT,
  p_classroom_id UUID,
  p_location TEXT,
  p_batch_name TEXT,
  p_brand_tag TEXT,
  p_theme_preset TEXT,
  p_cooldown INTEGER,
  p_force_chat_open BOOLEAN,
  p_new_code TEXT DEFAULT NULL,
  p_new_password TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE PLPGSQL SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_staff RECORD;
BEGIN
  SELECT * INTO v_staff FROM public._resolve_staff_by_passcode(p_passcode);
  IF NOT FOUND THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  UPDATE public.classrooms
  SET location = COALESCE(NULLIF(TRIM(p_location), ''), location),
      batch_name = COALESCE(NULLIF(TRIM(p_batch_name), ''), batch_name),
      brand_tag = COALESCE(p_brand_tag, brand_tag),
      theme_preset = COALESCE(NULLIF(TRIM(p_theme_preset), ''), theme_preset),
      chat_cooldown_sec = GREATEST(5, LEAST(600, COALESCE(p_cooldown, chat_cooldown_sec))),
      force_chat_open = COALESCE(p_force_chat_open, force_chat_open),
      invite_code = COALESCE(NULLIF(UPPER(TRIM(p_new_code)), ''), invite_code),
      batch_password_hash = CASE
        WHEN p_new_password IS NOT NULL AND length(TRIM(p_new_password)) >= 4
        THEN crypt(TRIM(p_new_password), gen_salt('bf'))
        ELSE batch_password_hash
      END
  WHERE id = p_classroom_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.teacher_reply_doubt(p_passcode TEXT, p_thread_id UUID, p_body TEXT)
RETURNS VOID
LANGUAGE PLPGSQL SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_staff RECORD;
BEGIN
  SELECT * INTO v_staff FROM public._resolve_staff_by_passcode(p_passcode);
  IF NOT FOUND THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  INSERT INTO public.doubt_messages (thread_id, sender_id, sender_name, sender_role, body)
  VALUES (p_thread_id, v_staff.staff_id, v_staff.staff_name, v_staff.staff_role, TRIM(p_body));
END;
$$;

CREATE OR REPLACE FUNCTION public.teacher_toggle_doubt(p_passcode TEXT, p_thread_id UUID)
RETURNS VOID
LANGUAGE PLPGSQL SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_staff RECORD;
BEGIN
  SELECT * INTO v_staff FROM public._resolve_staff_by_passcode(p_passcode);
  IF NOT FOUND THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  UPDATE public.doubt_threads
  SET status = CASE WHEN status = 'resolved' THEN 'open' ELSE 'resolved' END, updated_at = NOW()
  WHERE id = p_thread_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.teacher_moderate_student(p_passcode TEXT, p_student_id UUID, p_full_name TEXT DEFAULT NULL, p_is_banned BOOLEAN DEFAULT NULL, p_remove BOOLEAN DEFAULT FALSE)
RETURNS VOID
LANGUAGE PLPGSQL SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_staff RECORD;
BEGIN
  SELECT * INTO v_staff FROM public._resolve_staff_by_passcode(p_passcode);
  IF NOT FOUND THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF COALESCE(p_remove, FALSE) THEN
    DELETE FROM public.profiles WHERE id = p_student_id;
  ELSE
    UPDATE public.profiles
    SET full_name = COALESCE(NULLIF(TRIM(p_full_name), ''), full_name),
        is_banned = COALESCE(p_is_banned, is_banned)
    WHERE id = p_student_id;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.teacher_update_profile(p_passcode TEXT, p_full_name TEXT, p_email TEXT DEFAULT NULL, p_avatar_url TEXT DEFAULT NULL)
RETURNS VOID
LANGUAGE PLPGSQL SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_staff RECORD;
BEGIN
  SELECT * INTO v_staff FROM public._resolve_staff_by_passcode(p_passcode);
  IF NOT FOUND OR v_staff.staff_role <> 'teacher' THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  UPDATE public.teachers
  SET full_name = COALESCE(NULLIF(TRIM(p_full_name), ''), full_name),
      email = COALESCE(LOWER(TRIM(p_email)), email),
      avatar_url = COALESCE(p_avatar_url, avatar_url)
  WHERE id = v_staff.staff_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.teacher_post_chat(p_passcode TEXT, p_classroom_id UUID, p_body TEXT, p_wipe BOOLEAN DEFAULT FALSE)
RETURNS VOID
LANGUAGE PLPGSQL SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_staff RECORD;
BEGIN
  SELECT * INTO v_staff FROM public._resolve_staff_by_passcode(p_passcode);
  IF NOT FOUND THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  IF COALESCE(p_wipe, FALSE) THEN
    DELETE FROM public.discussion_messages WHERE classroom_id = p_classroom_id;
    RETURN;
  END IF;
  INSERT INTO public.discussion_messages (classroom_id, sender_id, sender_name, sender_role, body)
  VALUES (p_classroom_id, v_staff.staff_id, v_staff.staff_name, v_staff.staff_role, TRIM(p_body));
END;
$$;

-- Student RPCs (authenticated via Supabase Auth JWT auth.uid())
CREATE OR REPLACE FUNCTION public.student_get_classroom_state(p_classroom_id UUID)
RETURNS JSONB
LANGUAGE PLPGSQL STABLE SECURITY DEFINER SET search_path = public, extensions AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND classroom_id = p_classroom_id AND is_banned = FALSE
  ) THEN
    RAISE EXCEPTION 'Unauthorized classroom access';
  END IF;

  RETURN jsonb_build_object(
    'teachers', COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id', t.id, 'full_name', t.full_name, 'email', COALESCE(t.email, ''),
      'avatar_url', COALESCE(t.avatar_url, ''), 'allowed_classroom_ids', t.allowed_classroom_ids, 'is_active', t.is_active
    )) FROM public.teachers t WHERE t.is_active = TRUE), '[]'::jsonb),
    'assessments', COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id', a.id, 'classroom_id', a.classroom_id, 'title', a.title, 'subject', a.subject,
      'type', a.type, 'paper_mode', a.paper_mode, 'paper_pdf_url', COALESCE(a.paper_pdf_url, ''),
      'paper_pdf_name', COALESCE(a.paper_pdf_name, ''), 'scheduled_start', a.scheduled_start,
      'duration_sec', a.duration_sec, 'is_published', a.is_published,
      'questions', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'id', q.id, 'prompt', q.prompt, 'options', q.options,
        'correct_index', CASE
          WHEN EXISTS (SELECT 1 FROM public.attempts myat WHERE myat.assessment_id = a.id AND myat.student_id = auth.uid() AND myat.submitted_at IS NOT NULL)
          THEN q.correct_index ELSE NULL END,
        'marks', q.marks, 'negative', q.negative
      ) ORDER BY q.order_index ASC) FROM public.questions q WHERE q.assessment_id = a.id), '[]'::jsonb)
    ) ORDER BY a.created_at DESC) FROM public.assessments a WHERE a.classroom_id = p_classroom_id AND a.is_published = TRUE), '[]'::jsonb),
    'resources', COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id', r.id, 'classroom_id', r.classroom_id, 'title', r.title, 'subject', r.subject,
      'category', r.category, 'file_size_label', r.file_size_label,
      'summary_text', COALESCE(r.summary_text, ''), 'download_url', COALESCE(r.download_url, ''),
      'file_name', COALESCE(r.file_name, '')
    ) ORDER BY r.created_at DESC) FROM public.resources r WHERE r.classroom_id = p_classroom_id), '[]'::jsonb),
    'notices', COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id', n.id, 'classroom_id', n.classroom_id, 'title', n.title, 'body', n.body,
      'is_pinned', n.is_pinned, 'created_at', n.created_at
    ) ORDER BY n.created_at DESC) FROM public.notices n WHERE n.classroom_id = p_classroom_id), '[]'::jsonb),
    'profiles', COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id', p.id, 'classroom_id', p.classroom_id, 'full_name', p.full_name,
      'avatar_url', COALESCE(p.avatar_url, ''), 'role', p.role, 'is_banned', p.is_banned
    )) FROM public.profiles p WHERE p.classroom_id = p_classroom_id), '[]'::jsonb),
    'attempts', COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id', at.id, 'assessment_id', at.assessment_id, 'classroom_id', at.classroom_id,
      'student_id', at.student_id, 'student_name', COALESCE(at.student_name, ''),
      'answers_json', CASE WHEN at.student_id = auth.uid() THEN at.answers_json ELSE '{}'::jsonb END,
      'score', at.score, 'max_score', COALESCE(at.max_score, 0), 'submitted_at', at.submitted_at
    )) FROM public.attempts at WHERE at.classroom_id = p_classroom_id AND at.submitted_at IS NOT NULL), '[]'::jsonb),
    'doubt_threads', COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id', d.id, 'classroom_id', d.classroom_id, 'student_id', d.student_id,
      'student_name', COALESCE(d.student_name, 'Student'), 'student_email', COALESCE(d.student_email, ''),
      'subject', d.subject, 'status', d.status,
      'messages', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'sender_id', m.sender_id, 'sender_name', COALESCE(m.sender_name, 'User'),
        'role', COALESCE(m.sender_role, 'student'), 'body', m.body, 'created_at', m.created_at
      ) ORDER BY m.created_at ASC) FROM public.doubt_messages m WHERE m.thread_id = d.id), '[]'::jsonb)
    ) ORDER BY d.created_at DESC) FROM public.doubt_threads d WHERE d.classroom_id = p_classroom_id AND d.student_id = auth.uid()), '[]'::jsonb),
    'discussion_messages', COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id', cm.id, 'classroom_id', cm.classroom_id, 'sender_id', cm.sender_id,
      'sender_name', COALESCE(cm.sender_name, 'User'), 'role', COALESCE(cm.sender_role, 'student'),
      'body', cm.body, 'created_at', cm.created_at
    ) ORDER BY cm.created_at ASC) FROM public.discussion_messages cm WHERE cm.classroom_id = p_classroom_id), '[]'::jsonb)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.student_submit_direct(p_assessment_id UUID, p_answers JSONB)
RETURNS JSONB
LANGUAGE PLPGSQL SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
  v_prof public.profiles%ROWTYPE;
  v_asm public.assessments%ROWTYPE;
  v_q RECORD;
  v_score NUMERIC := 0;
  v_max NUMERIC := 0;
  v_chosen INTEGER;
  v_att_id UUID;
BEGIN
  SELECT * INTO v_prof FROM public.profiles WHERE id = auth.uid() AND is_banned = FALSE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unauthorized student'; END IF;

  SELECT * INTO v_asm FROM public.assessments WHERE id = p_assessment_id AND classroom_id = v_prof.classroom_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Assessment not found'; END IF;

  FOR v_q IN SELECT id, correct_index, marks, negative FROM public.questions WHERE assessment_id = p_assessment_id
  LOOP
    v_max := v_max + COALESCE(v_q.marks, 4);
    IF p_answers ? v_q.id::TEXT THEN
      v_chosen := (p_answers ->> v_q.id::TEXT)::INTEGER;
      IF v_chosen = v_q.correct_index THEN
        v_score := v_score + COALESCE(v_q.marks, 4);
      ELSE
        v_score := v_score - COALESCE(v_q.negative, 1);
      END IF;
    END IF;
  END LOOP;

  INSERT INTO public.attempts (assessment_id, classroom_id, student_id, student_name, answers_json, score, max_score, submitted_at)
  VALUES (p_assessment_id, v_prof.classroom_id, auth.uid(), v_prof.full_name, COALESCE(p_answers, '{}'::jsonb), v_score, v_max, NOW())
  ON CONFLICT (assessment_id, student_id) DO UPDATE
    SET answers_json = EXCLUDED.answers_json, score = EXCLUDED.score, max_score = EXCLUDED.max_score, submitted_at = NOW()
  RETURNING id INTO v_att_id;

  RETURN jsonb_build_object(
    'attempt_id', v_att_id,
    'score', v_score,
    'max_score', v_max,
    'questions', COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id', q.id, 'prompt', q.prompt, 'options', q.options, 'correct_index', q.correct_index, 'marks', q.marks, 'negative', q.negative
    ) ORDER BY q.order_index ASC) FROM public.questions q WHERE q.assessment_id = p_assessment_id), '[]'::jsonb)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.student_post_doubt(p_subject TEXT, p_body TEXT, p_thread_id UUID DEFAULT NULL)
RETURNS UUID
LANGUAGE PLPGSQL SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
  v_prof public.profiles%ROWTYPE;
  v_tid UUID := p_thread_id;
BEGIN
  SELECT * INTO v_prof FROM public.profiles WHERE id = auth.uid() AND is_banned = FALSE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unauthorized student'; END IF;

  IF v_tid IS NULL THEN
    INSERT INTO public.doubt_threads (classroom_id, student_id, student_name, student_email, subject, status)
    VALUES (v_prof.classroom_id, auth.uid(), v_prof.full_name, v_prof.email, TRIM(p_subject), 'open')
    RETURNING id INTO v_tid;
  END IF;

  INSERT INTO public.doubt_messages (thread_id, sender_id, sender_name, sender_role, body)
  VALUES (v_tid, auth.uid(), v_prof.full_name, 'student', TRIM(p_body));

  RETURN v_tid;
END;
$$;

CREATE OR REPLACE FUNCTION public.student_post_chat(p_body TEXT)
RETURNS UUID
LANGUAGE PLPGSQL SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
  v_prof public.profiles%ROWTYPE;
  v_id UUID;
BEGIN
  SELECT * INTO v_prof FROM public.profiles WHERE id = auth.uid() AND is_banned = FALSE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unauthorized student'; END IF;
  IF NOT public.is_chat_window_open(v_prof.classroom_id) THEN
    RAISE EXCEPTION 'Classroom chat is currently closed';
  END IF;

  INSERT INTO public.discussion_messages (classroom_id, sender_id, sender_name, sender_role, body)
  VALUES (v_prof.classroom_id, auth.uid(), v_prof.full_name, 'student', TRIM(p_body))
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

-- 10. STORAGE BUCKET (OPTIONAL FALLBACK WHEN R2 NOT CONFIGURED) ---------------
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('classroom-assets', 'classroom-assets', FALSE, 409600)
ON CONFLICT (id) DO NOTHING;

-- 11. INITIAL SEED DATA (SAFE IDEMPOTENT SEED) -------------------------------
INSERT INTO public.app_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

INSERT INTO public.classrooms (location, batch_name, invite_code, batch_password_hash, teacher_passcode_hash)
VALUES
  ('Delhi Center',  'Batch A · Target 2026', 'DEL-A-2026', crypt('delhiA@26', gen_salt('bf')),  crypt('TEACH-2026', gen_salt('bf'))),
  ('Delhi Center',  'Batch B · Foundation',  'DEL-B-2026', crypt('delhiB@26', gen_salt('bf')),  crypt('TEACH-2026', gen_salt('bf'))),
  ('Jaipur Center', 'Batch A · Rankers',     'JPR-A-2026', crypt('jaipurA@26', gen_salt('bf')), crypt('TEACH-2026', gen_salt('bf')))
ON CONFLICT (invite_code) DO NOTHING;

INSERT INTO public.developer_profile (id, full_name, headline, bio, links_json)
VALUES (
  1,
  'Ankit',
  'Developer · iPariksha',
  'Building iPariksha.',
  '[{"label":"Linktree","url":"https://linktr.ee/ankk11t"}]'::jsonb
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.teachers (full_name, email, passcode_hash, allowed_classroom_ids)
SELECT 'Prof. Meera Nair', 'meera@ipariksha.in', crypt('MEERA-2026', gen_salt('bf')), '"all"'::jsonb
WHERE NOT EXISTS (SELECT 1 FROM public.teachers WHERE email = 'meera@ipariksha.in');
