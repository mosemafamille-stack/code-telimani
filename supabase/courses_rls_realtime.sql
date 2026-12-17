BEGIN;

ALTER TABLE public.courses
  ADD COLUMN IF NOT EXISTS refused_by uuid[] NOT NULL DEFAULT '{}';

ALTER TABLE public.courses ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.courses FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.courses TO authenticated;

DO $$
DECLARE
  v_column record;
BEGIN
  FOR v_column IN
    SELECT column_name
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'courses'
  LOOP
    EXECUTE format(
      'REVOKE UPDATE (%I) ON TABLE public.courses FROM PUBLIC, anon, authenticated',
      v_column.column_name
    );
  END LOOP;
END;
$$;

GRANT UPDATE (statut, conducteur_id) ON TABLE public.courses TO authenticated;

DROP POLICY IF EXISTS courses_select_app_scope ON public.courses;
DROP POLICY IF EXISTS courses_select_app_scope_guard ON public.courses;
DROP POLICY IF EXISTS courses_insert_client_own_pending ON public.courses;
DROP POLICY IF EXISTS courses_insert_client_own_pending_guard ON public.courses;
DROP POLICY IF EXISTS courses_update_app_transitions ON public.courses;
DROP POLICY IF EXISTS courses_update_app_transitions_guard ON public.courses;

CREATE POLICY courses_select_app_scope
  ON public.courses
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles AS profile
      WHERE profile.id = auth.uid()
        AND profile.role = 'admin'
    )
    OR client_id = auth.uid()
    OR (
      conducteur_id = auth.uid()
      AND statut IN ('acceptee', 'en_cours', 'terminee')
    )
    OR (
      statut = 'en_attente'
      AND EXISTS (
        SELECT 1
        FROM public.profiles AS profile
        WHERE profile.id = auth.uid()
          AND (profile.est_conducteur IS TRUE OR profile.role IN ('driver', 'conducteur'))
          AND profile.vehicle_type = courses.vehicle_type
          AND profile.subscription_status = 'active'
          AND profile.subscription_expires_at > now()
      )
      AND NOT (auth.uid() = ANY(COALESCE(refused_by, '{}'::uuid[])))
    )
  );

CREATE POLICY courses_select_app_scope_guard
  ON public.courses
  AS RESTRICTIVE
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles AS profile
      WHERE profile.id = auth.uid()
        AND profile.role = 'admin'
    )
    OR client_id = auth.uid()
    OR (
      conducteur_id = auth.uid()
      AND statut IN ('acceptee', 'en_cours', 'terminee')
    )
    OR (
      statut = 'en_attente'
      AND EXISTS (
        SELECT 1
        FROM public.profiles AS profile
        WHERE profile.id = auth.uid()
          AND (profile.est_conducteur IS TRUE OR profile.role IN ('driver', 'conducteur'))
          AND profile.vehicle_type = courses.vehicle_type
          AND profile.subscription_status = 'active'
          AND profile.subscription_expires_at > now()
      )
      AND NOT (auth.uid() = ANY(COALESCE(refused_by, '{}'::uuid[])))
    )
  );

CREATE POLICY courses_insert_client_own_pending
  ON public.courses
  FOR INSERT
  TO authenticated
  WITH CHECK (
    client_id = auth.uid()
    AND conducteur_id IS NULL
    AND statut = 'en_attente'
    AND client_lat IS NULL
    AND client_lng IS NULL
    AND client_position_updated_at IS NULL
    AND conducteur_lat IS NULL
    AND conducteur_lng IS NULL
    AND conducteur_position_updated_at IS NULL
    AND COALESCE(cardinality(refused_by), 0) = 0
    AND EXISTS (
      SELECT 1
      FROM public.profiles AS profile
      WHERE profile.id = auth.uid()
        AND (profile.est_client IS TRUE OR profile.role IN ('client', 'admin'))
    )
  );

CREATE POLICY courses_insert_client_own_pending_guard
  ON public.courses
  AS RESTRICTIVE
  FOR INSERT
  TO authenticated
  WITH CHECK (
    client_id = auth.uid()
    AND conducteur_id IS NULL
    AND statut = 'en_attente'
    AND client_lat IS NULL
    AND client_lng IS NULL
    AND client_position_updated_at IS NULL
    AND conducteur_lat IS NULL
    AND conducteur_lng IS NULL
    AND conducteur_position_updated_at IS NULL
    AND COALESCE(cardinality(refused_by), 0) = 0
    AND EXISTS (
      SELECT 1
      FROM public.profiles AS profile
      WHERE profile.id = auth.uid()
        AND (profile.est_client IS TRUE OR profile.role IN ('client', 'admin'))
    )
  );

CREATE POLICY courses_update_app_transitions
  ON public.courses
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles AS profile
      WHERE profile.id = auth.uid()
        AND profile.role = 'admin'
    )
    OR
    (
      client_id = auth.uid()
      AND statut = 'en_attente'
      AND EXISTS (
        SELECT 1
        FROM public.profiles AS profile
        WHERE profile.id = auth.uid()
          AND (profile.est_client IS TRUE OR profile.role = 'client')
      )
    )
    OR (
      conducteur_id = auth.uid()
      AND statut IN ('acceptee', 'en_cours')
      AND EXISTS (
        SELECT 1
        FROM public.profiles AS profile
        WHERE profile.id = auth.uid()
          AND (profile.est_conducteur IS TRUE OR profile.role IN ('driver', 'conducteur'))
          AND profile.vehicle_type = courses.vehicle_type
      )
    )
    OR (
      conducteur_id IS NULL
      AND statut = 'en_attente'
      AND EXISTS (
        SELECT 1
        FROM public.profiles AS profile
        WHERE profile.id = auth.uid()
          AND (profile.est_conducteur IS TRUE OR profile.role IN ('driver', 'conducteur'))
          AND profile.vehicle_type = courses.vehicle_type
      )
      AND NOT (auth.uid() = ANY(COALESCE(refused_by, '{}'::uuid[])))
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.profiles AS profile
      WHERE profile.id = auth.uid()
        AND profile.role = 'admin'
    )
    OR
    (
      client_id = auth.uid()
      AND conducteur_id IS NULL
      AND statut = 'annulee'
      AND EXISTS (
        SELECT 1
        FROM public.profiles AS profile
        WHERE profile.id = auth.uid()
          AND (profile.est_client IS TRUE OR profile.role = 'client')
      )
    )
    OR (
      conducteur_id = auth.uid()
      AND statut IN ('acceptee', 'en_cours', 'terminee')
      AND EXISTS (
        SELECT 1
        FROM public.profiles AS profile
        WHERE profile.id = auth.uid()
          AND (profile.est_conducteur IS TRUE OR profile.role IN ('driver', 'conducteur'))
          AND profile.vehicle_type = courses.vehicle_type
      )
    )
  );

CREATE POLICY courses_update_app_transitions_guard
  ON public.courses
  AS RESTRICTIVE
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles AS profile
      WHERE profile.id = auth.uid()
        AND profile.role = 'admin'
    )
    OR
    (
      client_id = auth.uid()
      AND statut = 'en_attente'
      AND EXISTS (
        SELECT 1
        FROM public.profiles AS profile
        WHERE profile.id = auth.uid()
          AND (profile.est_client IS TRUE OR profile.role = 'client')
      )
    )
    OR (
      conducteur_id = auth.uid()
      AND statut IN ('acceptee', 'en_cours')
      AND EXISTS (
        SELECT 1
        FROM public.profiles AS profile
        WHERE profile.id = auth.uid()
          AND (profile.est_conducteur IS TRUE OR profile.role IN ('driver', 'conducteur'))
          AND profile.vehicle_type = courses.vehicle_type
      )
    )
    OR (
      conducteur_id IS NULL
      AND statut = 'en_attente'
      AND EXISTS (
        SELECT 1
        FROM public.profiles AS profile
        WHERE profile.id = auth.uid()
          AND (profile.est_conducteur IS TRUE OR profile.role IN ('driver', 'conducteur'))
          AND profile.vehicle_type = courses.vehicle_type
      )
      AND NOT (auth.uid() = ANY(COALESCE(refused_by, '{}'::uuid[])))
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.profiles AS profile
      WHERE profile.id = auth.uid()
        AND profile.role = 'admin'
    )
    OR
    (
      client_id = auth.uid()
      AND conducteur_id IS NULL
      AND statut = 'annulee'
      AND EXISTS (
        SELECT 1
        FROM public.profiles AS profile
        WHERE profile.id = auth.uid()
          AND (profile.est_client IS TRUE OR profile.role = 'client')
      )
    )
    OR (
      conducteur_id = auth.uid()
      AND statut IN ('acceptee', 'en_cours', 'terminee')
      AND EXISTS (
        SELECT 1
        FROM public.profiles AS profile
        WHERE profile.id = auth.uid()
          AND (profile.est_conducteur IS TRUE OR profile.role IN ('driver', 'conducteur'))
          AND profile.vehicle_type = courses.vehicle_type
      )
    )
  );

CREATE OR REPLACE FUNCTION public.guard_course_user_transition()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_subscription_status text;
  v_expiry timestamptz;
BEGIN
  IF current_user <> 'authenticated' THEN
    RETURN NEW;
  END IF;

  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Une session authentifiée est requise.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.profiles AS profile
    WHERE profile.id = auth.uid()
      AND profile.role = 'admin'
  ) THEN
    RETURN NEW;
  END IF;

  IF OLD.client_id = auth.uid()
    AND OLD.statut = 'en_attente'
    AND NEW.statut = 'annulee'
    AND NEW.conducteur_id IS NOT DISTINCT FROM OLD.conducteur_id
    AND EXISTS (
      SELECT 1
      FROM public.profiles AS profile
      WHERE profile.id = auth.uid()
        AND (profile.est_client IS TRUE OR profile.role = 'client')
    ) THEN
    RETURN NEW;
  END IF;

  IF OLD.conducteur_id = auth.uid()
    AND OLD.statut = 'acceptee'
    AND NEW.statut = 'en_cours'
    AND NEW.conducteur_id IS NOT DISTINCT FROM OLD.conducteur_id THEN
    RETURN NEW;
  END IF;

  IF OLD.conducteur_id = auth.uid()
    AND OLD.statut = 'en_cours'
    AND NEW.statut = 'terminee'
    AND NEW.conducteur_id IS NOT DISTINCT FROM OLD.conducteur_id THEN
    RETURN NEW;
  END IF;

  IF OLD.statut = 'en_attente'
    AND OLD.conducteur_id IS NULL
    AND NEW.statut = 'acceptee'
    AND NEW.conducteur_id = auth.uid()
    AND NOT (auth.uid() = ANY(COALESCE(OLD.refused_by, '{}'::uuid[]))) THEN
    SELECT profile.subscription_status, profile.subscription_expires_at
    INTO v_subscription_status, v_expiry
    FROM public.profiles AS profile
    WHERE profile.id = auth.uid()
      AND (profile.est_conducteur IS TRUE OR profile.role IN ('driver', 'conducteur'));

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Seul un conducteur peut accepter une course.';
    END IF;

    IF v_subscription_status IS DISTINCT FROM 'active'
      OR v_expiry IS NULL
      OR v_expiry <= now() THEN
      RAISE EXCEPTION 'Un abonnement conducteur actif est requis pour accepter une course.';
    END IF;

    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Transition de course non autorisée.';
END;
$$;

DROP TRIGGER IF EXISTS courses_guard_user_transition ON public.courses;
CREATE TRIGGER courses_guard_user_transition
  BEFORE UPDATE OF statut, conducteur_id ON public.courses
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_course_user_transition();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime'
  ) THEN
    RAISE EXCEPTION 'La publication supabase_realtime est introuvable.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'courses'
  ) THEN
    EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.courses';
  END IF;
END;
$$;

COMMIT;
