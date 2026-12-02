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

DROP POLICY IF EXISTS teachers_read_safe ON public.teachers;
CREATE POLICY teachers_read_safe ON public.teachers
  FOR SELECT USING (is_active = TRUE);

DROP POLICY IF EXISTS dev_profile_public_read ON public.developer_profile;
CREATE POLICY dev_profile_public_read ON public.developer_profile
  FOR SELECT USING (TRUE);

DROP POLICY IF EXISTS dev_profile_admin_write ON public.developer_profile;
CREATE POLICY dev_profile_admin_write ON public.developer_profile
  FOR ALL USING (TRUE) WITH CHECK (TRUE);

-- 10. STORAGE BUCKET (OPTIONAL FALLBACK WHEN R2 NOT CONFIGURED) ---------------
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('classroom-assets', 'classroom-assets', FALSE, 409600)
ON CONFLICT (id) DO NOTHING;

-- 11. INITIAL SEED DATA (SAFE IDEMPOTENT SEED) -------------------------------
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
  'Developer & Creator of iPariksha',
  'Designing fast, accessible, classroom-first learning and assessment platforms.',
  '[{"label":"Linktree","url":"https://linktr.ee/ankk11t"}]'::jsonb
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.teachers (full_name, email, passcode_hash, allowed_classroom_ids)
SELECT 'Prof. Meera Nair', 'meera@ipariksha.in', crypt('MEERA-2026', gen_salt('bf')), '"all"'::jsonb
WHERE NOT EXISTS (SELECT 1 FROM public.teachers WHERE email = 'meera@ipariksha.in');
