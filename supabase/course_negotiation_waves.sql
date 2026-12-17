BEGIN;

ALTER TABLE public.courses
  ADD COLUMN IF NOT EXISTS batch_driver_ids uuid[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS batch_number integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS batch_expires_at timestamptz;

CREATE TABLE IF NOT EXISTS public.course_batch_driver_history (
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  driver_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  batch_number integer NOT NULL,
  offered_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (course_id, driver_id)
);

ALTER TABLE public.course_batch_driver_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.course_batch_driver_history FROM PUBLIC, anon, authenticated;

CREATE INDEX IF NOT EXISTS course_offres_course_driver_status_idx
  ON public.course_offres (course_id, conducteur_id, statut);

ALTER TABLE public.course_offres ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON TABLE public.course_offres TO authenticated;
DROP POLICY IF EXISTS course_offres_course_participants_select ON public.course_offres;
CREATE POLICY course_offres_course_participants_select
  ON public.course_offres
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.courses AS course
      WHERE course.id = course_offres.course_id
        AND (
          course.client_id = auth.uid()
          OR course.conducteur_id = auth.uid()
          OR auth.uid() = ANY(COALESCE(course.batch_driver_ids, '{}'::uuid[]))
          OR EXISTS (
            SELECT 1
            FROM public.profiles AS profile
            WHERE profile.id = auth.uid()
              AND profile.role = 'admin'
          )
        )
    )
  );

DROP POLICY IF EXISTS courses_batch_scope_select ON public.courses;
CREATE POLICY courses_batch_scope_select
  ON public.courses
  AS RESTRICTIVE
  FOR SELECT
  TO authenticated
  USING (
    statut <> 'en_attente'
    OR client_id = auth.uid()
    OR auth.uid() = ANY(COALESCE(batch_driver_ids, '{}'::uuid[]))
    OR EXISTS (
      SELECT 1
      FROM public.profiles AS profile
      WHERE profile.id = auth.uid()
        AND profile.role = 'admin'
    )
  );

DROP POLICY IF EXISTS courses_batch_scope_update ON public.courses;
CREATE POLICY courses_batch_scope_update
  ON public.courses
  AS RESTRICTIVE
  FOR UPDATE
  TO authenticated
  USING (
    statut <> 'en_attente'
    OR client_id = auth.uid()
    OR auth.uid() = ANY(COALESCE(batch_driver_ids, '{}'::uuid[]))
    OR EXISTS (
      SELECT 1
      FROM public.profiles AS profile
      WHERE profile.id = auth.uid()
        AND profile.role = 'admin'
    )
  )
  WITH CHECK (
    statut <> 'en_attente'
    OR client_id = auth.uid()
    OR auth.uid() = ANY(COALESCE(batch_driver_ids, '{}'::uuid[]))
    OR EXISTS (
      SELECT 1
      FROM public.profiles AS profile
      WHERE profile.id = auth.uid()
        AND profile.role = 'admin'
    )
  );

CREATE OR REPLACE FUNCTION public.advance_course_batch(p_course_id uuid)
RETURNS public.courses
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_course public.courses%ROWTYPE;
  v_next_driver_ids uuid[];
  v_next_batch_number integer;
  v_batch_was_assigned boolean;
BEGIN
  SELECT *
  INTO v_course
  FROM public.courses
  WHERE id = p_course_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Course introuvable.';
  END IF;

  IF auth.uid() IS NULL THEN
    IF auth.role() IS DISTINCT FROM 'service_role' THEN
      RAISE EXCEPTION 'Une session authentifiée est requise.';
    END IF;
  ELSIF auth.uid() <> v_course.client_id
    AND NOT (auth.uid() = ANY(COALESCE(v_course.batch_driver_ids, '{}'::uuid[])))
    AND NOT EXISTS (
      SELECT 1
      FROM public.course_batch_driver_history AS history
      WHERE history.course_id = p_course_id
        AND history.driver_id = auth.uid()
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.profiles AS profile
      WHERE profile.id = auth.uid()
        AND profile.role = 'admin'
    ) THEN
    RAISE EXCEPTION 'Accès refusé pour faire avancer cette course.';
  END IF;

  IF v_course.statut <> 'en_attente' THEN
    RETURN v_course;
  END IF;

  IF cardinality(COALESCE(v_course.batch_driver_ids, '{}'::uuid[])) > 0
    AND EXISTS (
      SELECT 1
      FROM public.course_offres AS offer
      WHERE offer.course_id = p_course_id
        AND offer.conducteur_id = ANY(v_course.batch_driver_ids)
        AND offer.statut = 'proposee'
    ) THEN
    RETURN v_course;
  END IF;

  v_batch_was_assigned := cardinality(COALESCE(v_course.batch_driver_ids, '{}'::uuid[])) > 0;
  IF v_batch_was_assigned
    AND v_course.batch_expires_at > now()
    AND NOT (v_course.batch_driver_ids <@ COALESCE(v_course.refused_by, '{}'::uuid[])) THEN
    RETURN v_course;
  END IF;
  IF NOT v_batch_was_assigned
    AND v_course.batch_expires_at > now() THEN
    RETURN v_course;
  END IF;

  SELECT COALESCE(array_agg(candidate.driver_id ORDER BY candidate.distance_km, candidate.driver_id), '{}'::uuid[])
  INTO v_next_driver_ids
  FROM (
    SELECT
      presence.driver_id,
      2 * 6371.0088 * asin(sqrt(least(
        1.0,
        sin(radians(presence.latitude - v_course.depart_lat) / 2) ^ 2
          + cos(radians(v_course.depart_lat)) * cos(radians(presence.latitude))
          * sin(radians(presence.longitude - v_course.depart_lng) / 2) ^ 2
      ))) AS distance_km
    FROM public.driver_presence AS presence
    JOIN public.profiles AS driver ON driver.id = presence.driver_id
    WHERE v_course.depart_lat IS NOT NULL
      AND v_course.depart_lng IS NOT NULL
      AND driver.id <> v_course.client_id
      AND (
        driver.est_conducteur IS TRUE
        OR driver.role IN ('driver', 'conducteur')
      )
      AND driver.vehicle_type = v_course.vehicle_type
      AND presence.vehicle_type = v_course.vehicle_type
      AND presence.updated_at >= now() - interval '45 seconds'
      AND driver.subscription_status = 'active'
      AND driver.subscription_expires_at > now()
      AND NOT (driver.id = ANY(COALESCE(v_course.refused_by, '{}'::uuid[])))
      AND NOT EXISTS (
        SELECT 1
        FROM public.course_batch_driver_history AS history
        WHERE history.course_id = p_course_id
          AND history.driver_id = driver.id
      )
      AND NOT EXISTS (
        SELECT 1
        FROM public.courses AS active_course
        WHERE active_course.conducteur_id = driver.id
          AND active_course.statut IN ('acceptee', 'en_cours')
      )
    ORDER BY distance_km, presence.driver_id
    LIMIT 3
  ) AS candidate;

  IF cardinality(v_next_driver_ids) > 0 THEN
    v_next_batch_number := CASE
      WHEN v_course.batch_expires_at IS NULL THEN GREATEST(v_course.batch_number, 1)
      ELSE v_course.batch_number + 1
    END;
    INSERT INTO public.course_batch_driver_history (course_id, driver_id, batch_number)
    SELECT p_course_id, driver_id, v_next_batch_number
    FROM unnest(v_next_driver_ids) AS driver_id
    ON CONFLICT (course_id, driver_id) DO NOTHING;
  ELSE
    v_next_batch_number := GREATEST(v_course.batch_number, 1);
  END IF;

  UPDATE public.courses
  SET batch_driver_ids = v_next_driver_ids,
      batch_number = v_next_batch_number,
      batch_expires_at = now() + interval '30 seconds'
  WHERE id = p_course_id
  RETURNING * INTO v_course;

  RETURN v_course;
END;
$$;

CREATE OR REPLACE FUNCTION public.initialize_course_batch()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.statut = 'en_attente' THEN
    PERFORM public.advance_course_batch(NEW.id);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS courses_initialize_driver_batch ON public.courses;
CREATE TRIGGER courses_initialize_driver_batch
  AFTER INSERT ON public.courses
  FOR EACH ROW
  EXECUTE FUNCTION public.initialize_course_batch();

CREATE OR REPLACE FUNCTION public.proposer_offre_course(
  p_course_id uuid,
  p_conducteur_id uuid,
  p_prix integer,
  p_message text DEFAULT NULL
)
RETURNS public.course_offres
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_course public.courses%ROWTYPE;
  v_offer public.course_offres%ROWTYPE;
  v_sender_role public.course_offres.sender_role%TYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Une session authentifiée est requise pour envoyer une offre.';
  END IF;
  IF p_prix IS NULL OR p_prix <= 0 THEN
    RAISE EXCEPTION 'Le prix proposé doit être un montant positif.';
  END IF;

  SELECT *
  INTO v_course
  FROM public.courses
  WHERE id = p_course_id
  FOR UPDATE;

  IF NOT FOUND OR v_course.statut <> 'en_attente' THEN
    RAISE EXCEPTION 'Cette course n’accepte plus de négociation.';
  END IF;
  IF p_conducteur_id IS NULL
    OR NOT (p_conducteur_id = ANY(COALESCE(v_course.batch_driver_ids, '{}'::uuid[])))
    OR v_course.batch_expires_at IS NULL
    OR v_course.batch_expires_at <= now() THEN
    RAISE EXCEPTION 'Cette course n’est plus diffusée à ce conducteur.';
  END IF;

  IF auth.uid() = v_course.client_id THEN
    v_sender_role := 'client';
  ELSIF auth.uid() = p_conducteur_id
    AND EXISTS (
      SELECT 1
      FROM public.profiles AS profile
      WHERE profile.id = auth.uid()
        AND (profile.est_conducteur IS TRUE OR profile.role IN ('driver', 'conducteur'))
        AND profile.vehicle_type = v_course.vehicle_type
        AND profile.subscription_status = 'active'
        AND profile.subscription_expires_at > now()
    ) THEN
    v_sender_role := 'conducteur';
  ELSE
    RAISE EXCEPTION 'Seuls le client et le conducteur destinataire peuvent proposer un prix.';
  END IF;

  UPDATE public.course_offres
  SET statut = 'refusee'
  WHERE course_id = p_course_id
    AND conducteur_id = p_conducteur_id
    AND statut = 'proposee';

  INSERT INTO public.course_offres (
    course_id,
    sender_id,
    conducteur_id,
    sender_role,
    prix,
    message,
    statut
  )
  VALUES (
    p_course_id,
    auth.uid(),
    p_conducteur_id,
    v_sender_role,
    p_prix,
    NULLIF(trim(p_message), ''),
    'proposee'
  )
  RETURNING * INTO v_offer;

  RETURN v_offer;
END;
$$;

CREATE OR REPLACE FUNCTION public.refuser_offre_course(p_offre_id uuid)
RETURNS public.course_offres
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_offer public.course_offres%ROWTYPE;
  v_course public.courses%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Une session authentifiée est requise.';
  END IF;

  SELECT *
  INTO v_offer
  FROM public.course_offres
  WHERE id = p_offre_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Offre introuvable.';
  END IF;

  SELECT *
  INTO v_course
  FROM public.courses
  WHERE id = v_offer.course_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Course introuvable.';
  END IF;

  SELECT *
  INTO v_offer
  FROM public.course_offres
  WHERE id = p_offre_id
  FOR UPDATE;

  IF NOT FOUND OR v_offer.statut <> 'proposee' THEN
    RAISE EXCEPTION 'Cette offre n’est plus disponible.';
  END IF;

  IF auth.uid() = v_offer.sender_id
    OR auth.uid() NOT IN (v_course.client_id, v_offer.conducteur_id) THEN
    RAISE EXCEPTION 'Seul le destinataire de cette offre peut la refuser.';
  END IF;

  UPDATE public.course_offres
  SET statut = 'refusee'
  WHERE id = p_offre_id
  RETURNING * INTO v_offer;

  PERFORM public.advance_course_batch(v_course.id);
  RETURN v_offer;
END;
$$;

REVOKE ALL ON FUNCTION public.advance_course_batch(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.initialize_course_batch() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.proposer_offre_course(uuid, uuid, integer, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.refuser_offre_course(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.advance_course_batch(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.proposer_offre_course(uuid, uuid, integer, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.refuser_offre_course(uuid) TO authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
    AND NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'course_offres'
    ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.course_offres;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
    AND NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'courses'
    ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.courses;
  END IF;
END;
$$;

COMMIT;
