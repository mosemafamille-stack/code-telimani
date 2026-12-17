BEGIN;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS vehicle_type text,
  ADD COLUMN IF NOT EXISTS subscription_status text NOT NULL DEFAULT 'inactive',
  ADD COLUMN IF NOT EXISTS subscription_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_payment_provider text;

WITH legacy_subscriptions AS (
  SELECT
    profile.id,
    NULLIF(to_jsonb(profile)->>'abonnement_expire_le', '') AS expiry
  FROM public.profiles AS profile
)
UPDATE public.profiles AS profile
SET
  subscription_expires_at = CASE
    WHEN legacy.expiry ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      THEN ((legacy.expiry::date + 1)::timestamp AT TIME ZONE 'UTC') - interval '1 second'
    ELSE legacy.expiry::timestamptz
  END,
  subscription_status = CASE
    WHEN legacy.expiry ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      THEN CASE WHEN legacy.expiry::date >= CURRENT_DATE THEN 'active' ELSE 'expired' END
    ELSE CASE WHEN legacy.expiry::timestamptz > now() THEN 'active' ELSE 'expired' END
  END
FROM legacy_subscriptions AS legacy
WHERE profile.id = legacy.id
  AND profile.subscription_expires_at IS NULL
  AND legacy.expiry ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.profiles'::regclass
      AND conname = 'profiles_subscription_status_check'
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_subscription_status_check
      CHECK (subscription_status IN ('active', 'inactive', 'expired'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.profiles'::regclass
      AND conname = 'profiles_last_payment_provider_check'
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_last_payment_provider_check
      CHECK (last_payment_provider IS NULL OR last_payment_provider IN ('orange_money', 'wave'));
  END IF;
END;
$$;

UPDATE public.profiles
SET vehicle_type = CASE
  WHEN (est_conducteur IS TRUE OR role IN ('driver', 'conducteur')) AND vehicle_type IN ('moto', 'taxi_voiture') THEN vehicle_type
  WHEN est_conducteur IS TRUE OR role IN ('driver', 'conducteur') THEN 'moto'
  ELSE NULL
END
WHERE vehicle_type IS DISTINCT FROM CASE
  WHEN (est_conducteur IS TRUE OR role IN ('driver', 'conducteur')) AND vehicle_type IN ('moto', 'taxi_voiture') THEN vehicle_type
  WHEN est_conducteur IS TRUE OR role IN ('driver', 'conducteur') THEN 'moto'
  ELSE NULL
END;

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_vehicle_type_check;

DO $$
BEGIN
  ALTER TABLE public.profiles
    ADD CONSTRAINT profiles_vehicle_type_check
    CHECK (
      ((est_conducteur IS TRUE OR role IN ('driver', 'conducteur')) AND vehicle_type IS NOT NULL AND vehicle_type IN ('moto', 'taxi_voiture'))
      OR (role = 'client' AND est_conducteur IS NOT TRUE AND vehicle_type IS NULL)
      OR (role = 'admin' AND (vehicle_type IS NULL OR vehicle_type IN ('moto', 'taxi_voiture')))
    );
END;
$$;

ALTER TABLE public.courses
  ADD COLUMN IF NOT EXISTS vehicle_type text NOT NULL DEFAULT 'moto';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.courses'::regclass
      AND conname = 'courses_vehicle_type_check'
  ) THEN
    ALTER TABLE public.courses
      ADD CONSTRAINT courses_vehicle_type_check
      CHECK (vehicle_type IN ('moto', 'taxi_voiture'));
  END IF;
END;
$$;

DROP FUNCTION IF EXISTS public.get_nearby_available_driver_count_for_course(uuid);
CREATE OR REPLACE FUNCTION public.get_nearby_available_driver_count_for_course(
  p_course_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_pickup_lat double precision;
  v_pickup_lng double precision;
  v_vehicle_type text;
  v_refused_by uuid[];
  v_count integer;
  v_closest_distance double precision;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND (est_conducteur IS TRUE OR role IN ('driver', 'conducteur', 'admin'))
  ) THEN
    RAISE EXCEPTION 'Seul un conducteur authentifié peut vérifier la disponibilité à proximité.';
  END IF;

  SELECT course.depart_lat, course.depart_lng, course.vehicle_type, course.refused_by
  INTO v_pickup_lat, v_pickup_lng, v_vehicle_type, v_refused_by
  FROM public.courses AS course
  WHERE course.id = p_course_id
    AND course.statut = 'en_attente'
    AND NOT (auth.uid() = ANY(COALESCE(course.refused_by, '{}'::uuid[])));

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cette demande en attente est introuvable ou a déjà été refusée.';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND (est_conducteur IS TRUE OR role IN ('driver', 'conducteur', 'admin'))
      AND (role = 'admin' OR vehicle_type = v_vehicle_type)
  ) THEN
    RAISE EXCEPTION 'Cette course ne correspond pas au véhicule enregistré sur votre profil.';
  END IF;
  IF v_pickup_lat IS NULL OR v_pickup_lng IS NULL THEN
    RAISE EXCEPTION 'Le point de départ de cette course ne possède pas de coordonnées GPS.';
  END IF;

  SELECT count(*)::integer, min(available.distance_km)
  INTO v_count, v_closest_distance
  FROM (
    SELECT 2 * 6371.0088 * asin(sqrt(least(
      1.0,
      sin(radians(presence.latitude - v_pickup_lat) / 2) ^ 2
        + cos(radians(v_pickup_lat)) * cos(radians(presence.latitude))
        * sin(radians(presence.longitude - v_pickup_lng) / 2) ^ 2
    ))) AS distance_km
    FROM public.driver_presence AS presence
    JOIN public.profiles AS driver ON driver.id = presence.driver_id
    WHERE (driver.est_conducteur IS TRUE OR driver.role IN ('driver', 'conducteur'))
      AND driver.id <> auth.uid()
      AND driver.vehicle_type = v_vehicle_type
      AND NOT (driver.id = ANY(COALESCE(v_refused_by, '{}'::uuid[])))
      AND presence.vehicle_type = v_vehicle_type
      AND presence.updated_at >= now() - interval '45 seconds'
      AND driver.subscription_status = 'active'
      AND driver.subscription_expires_at > now()
      AND NOT EXISTS (
        SELECT 1
        FROM public.courses AS active_course
        WHERE active_course.conducteur_id = driver.id
          AND active_course.statut IN ('acceptee', 'en_cours')
      )
  ) AS available
  WHERE available.distance_km <= 5;

  RETURN jsonb_build_object(
    'available_driver_count', v_count,
    'closest_distance_km', v_closest_distance
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_nearby_available_driver_count_for_course(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_nearby_available_driver_count_for_course(uuid) TO authenticated;

CREATE TABLE IF NOT EXISTS public.driver_presence (
  driver_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.driver_presence
  ADD COLUMN IF NOT EXISTS vehicle_type text NOT NULL DEFAULT 'moto';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.driver_presence'::regclass
      AND conname = 'driver_presence_vehicle_type_check'
  ) THEN
    ALTER TABLE public.driver_presence
      ADD CONSTRAINT driver_presence_vehicle_type_check
      CHECK (vehicle_type IN ('moto', 'taxi_voiture'));
  END IF;
END;
$$;

ALTER TABLE public.driver_presence ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS driver_presence_own_insert ON public.driver_presence;
CREATE POLICY driver_presence_own_insert ON public.driver_presence
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = driver_id);

DROP POLICY IF EXISTS driver_presence_own_update ON public.driver_presence;
CREATE POLICY driver_presence_own_update ON public.driver_presence
  FOR UPDATE TO authenticated
  USING (auth.uid() = driver_id)
  WITH CHECK (auth.uid() = driver_id);

DROP FUNCTION IF EXISTS public.update_driver_presence(double precision, double precision);
DROP FUNCTION IF EXISTS public.update_driver_presence(double precision, double precision, text);

CREATE OR REPLACE FUNCTION public.update_driver_presence(
  p_latitude double precision,
  p_longitude double precision,
  p_vehicle_type text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Une session authentifiée est requise.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid()
      AND (est_conducteur IS TRUE OR role IN ('driver', 'conducteur', 'admin'))
      AND (role = 'admin' OR vehicle_type = p_vehicle_type)
  ) THEN
    RAISE EXCEPTION 'Le véhicule de présence doit correspondre à celui enregistré sur le profil conducteur.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid()
      AND (est_conducteur IS TRUE OR role IN ('driver', 'conducteur', 'admin'))
      AND (
        role = 'admin'
        OR (
          subscription_status = 'active'
          AND subscription_expires_at > now()
        )
      )
  ) THEN
    RAISE EXCEPTION 'Un abonnement conducteur actif est requis pour passer en ligne.';
  END IF;
  IF p_latitude IS NULL OR p_latitude NOT BETWEEN -90 AND 90
    OR p_longitude IS NULL OR p_longitude NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION 'Coordonnées GPS invalides.';
  END IF;
  IF p_vehicle_type IS NULL OR p_vehicle_type NOT IN ('moto', 'taxi_voiture') THEN
    RAISE EXCEPTION 'Type de véhicule invalide.';
  END IF;

  INSERT INTO public.driver_presence(driver_id, latitude, longitude, vehicle_type, updated_at)
  VALUES (auth.uid(), p_latitude, p_longitude, p_vehicle_type, now())
  ON CONFLICT (driver_id) DO UPDATE
  SET latitude = EXCLUDED.latitude,
      longitude = EXCLUDED.longitude,
      vehicle_type = EXCLUDED.vehicle_type,
      updated_at = EXCLUDED.updated_at;
END;
$$;

REVOKE ALL ON FUNCTION public.update_driver_presence(double precision, double precision, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_driver_presence(double precision, double precision, text) TO authenticated;

DROP FUNCTION IF EXISTS public.get_nearby_drivers(double precision, double precision, double precision);
DROP FUNCTION IF EXISTS public.get_nearby_drivers(double precision, double precision, double precision, text);
CREATE OR REPLACE FUNCTION public.get_nearby_drivers(
  p_latitude double precision,
  p_longitude double precision,
  p_max_distance_km double precision,
  p_vehicle_type text
)
RETURNS TABLE(driver_id uuid, latitude double precision, longitude double precision)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    presence.driver_id,
    presence.latitude,
    presence.longitude
  FROM public.driver_presence AS presence
  JOIN public.profiles AS driver ON driver.id = presence.driver_id
  WHERE auth.uid() IS NOT NULL
    AND p_latitude BETWEEN -90 AND 90
    AND p_longitude BETWEEN -180 AND 180
    AND p_vehicle_type IN ('moto', 'taxi_voiture')
    AND (driver.est_conducteur IS TRUE OR driver.role IN ('driver', 'conducteur'))
    AND driver.vehicle_type = p_vehicle_type
    AND presence.vehicle_type = p_vehicle_type
    AND presence.updated_at >= now() - interval '45 seconds'
    AND driver.subscription_status = 'active'
    AND driver.subscription_expires_at > now()
    AND NOT EXISTS (
      SELECT 1
      FROM public.courses AS active_course
      WHERE active_course.conducteur_id = driver.id
        AND active_course.statut IN ('acceptee', 'en_cours')
    )
    AND 2 * 6371.0088 * asin(sqrt(least(
      1.0,
      sin(radians(presence.latitude - p_latitude) / 2) ^ 2
        + cos(radians(p_latitude)) * cos(radians(presence.latitude))
        * sin(radians(presence.longitude - p_longitude) / 2) ^ 2
    ))) <= LEAST(GREATEST(COALESCE(p_max_distance_km, 0), 0), 5)
  ORDER BY
    2 * 6371.0088 * asin(sqrt(least(
      1.0,
      sin(radians(presence.latitude - p_latitude) / 2) ^ 2
        + cos(radians(p_latitude)) * cos(radians(presence.latitude))
        * sin(radians(presence.longitude - p_longitude) / 2) ^ 2
    )));
$$;

REVOKE ALL ON FUNCTION public.get_nearby_drivers(double precision, double precision, double precision, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_nearby_drivers(double precision, double precision, double precision, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
