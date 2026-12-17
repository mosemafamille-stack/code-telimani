BEGIN;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS referral_code text,
  ADD COLUMN IF NOT EXISTS referred_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS referral_bonus_days integer NOT NULL DEFAULT 0;

UPDATE public.profiles
SET referral_bonus_days = 0
WHERE referral_bonus_days IS NULL;

ALTER TABLE public.profiles
  ALTER COLUMN referral_bonus_days SET DEFAULT 0,
  ALTER COLUMN referral_bonus_days SET NOT NULL;

DO $$
DECLARE
  v_missing_columns text;
BEGIN
  SELECT string_agg(required.column_name, ', ' ORDER BY required.column_name)
  INTO v_missing_columns
  FROM (
    VALUES
      ('device_id'),
      ('est_client'),
      ('est_conducteur'),
      ('full_name'),
      ('phone_number'),
      ('referral_bonus_days'),
      ('referral_code'),
      ('referred_by'),
      ('role'),
      ('subscription_expires_at'),
      ('subscription_status'),
      ('vehicle_type')
  ) AS required(column_name)
  WHERE NOT EXISTS (
    SELECT 1
    FROM information_schema.columns AS profile_column
    WHERE profile_column.table_schema = 'public'
      AND profile_column.table_name = 'profiles'
      AND profile_column.column_name = required.column_name
  );

  IF v_missing_columns IS NOT NULL THEN
    RAISE EXCEPTION 'Colonnes requises manquantes dans public.profiles : %. Appliquez d’abord les migrations de profils et d’abonnements.',
      v_missing_columns;
  END IF;
END;
$$;

DO $$
DECLARE
  v_missing_columns text;
BEGIN
  SELECT string_agg(required.column_name, ', ' ORDER BY required.column_name)
  INTO v_missing_columns
  FROM (
    VALUES
      ('client_id'),
      ('id'),
      ('statut')
  ) AS required(column_name)
  WHERE NOT EXISTS (
    SELECT 1
    FROM information_schema.columns AS course_column
    WHERE course_column.table_schema = 'public'
      AND course_column.table_name = 'courses'
      AND course_column.column_name = required.column_name
  );

  IF v_missing_columns IS NOT NULL THEN
    RAISE EXCEPTION 'Colonnes requises manquantes dans public.courses : %. Appliquez d’abord la migration des courses.',
      v_missing_columns;
  END IF;
END;
$$;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.profiles TO authenticated;
GRANT INSERT (
  id,
  full_name,
  phone_number,
  role,
  est_client,
  est_conducteur,
  vehicle_type,
  device_id
) ON TABLE public.profiles TO authenticated;

DROP POLICY IF EXISTS profiles_select_own ON public.profiles;
CREATE POLICY profiles_select_own
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (id = auth.uid());

DROP POLICY IF EXISTS profiles_select_own_guard ON public.profiles;
CREATE POLICY profiles_select_own_guard
  ON public.profiles
  AS RESTRICTIVE
  FOR SELECT
  TO authenticated
  USING (id = auth.uid());

DROP POLICY IF EXISTS profiles_insert_own_role ON public.profiles;
CREATE POLICY profiles_insert_own_role
  ON public.profiles
  FOR INSERT
  TO authenticated
  WITH CHECK (
    id = auth.uid()
    AND role IN ('client', 'driver')
    AND full_name IS NOT NULL
    AND btrim(full_name) <> ''
    AND phone_number ~ '^\+223[0-9]{8}$'
    AND (
      (role = 'client' AND est_client IS TRUE AND est_conducteur IS NOT TRUE AND vehicle_type IS NULL)
      OR
      (role = 'driver' AND est_conducteur IS TRUE AND est_client IS NOT TRUE AND vehicle_type IN ('moto', 'taxi_voiture'))
    )
  );

DROP POLICY IF EXISTS profiles_insert_own_role_guard ON public.profiles;
CREATE POLICY profiles_insert_own_role_guard
  ON public.profiles
  AS RESTRICTIVE
  FOR INSERT
  TO authenticated
  WITH CHECK (
    id = auth.uid()
    AND role IN ('client', 'driver')
    AND full_name IS NOT NULL
    AND btrim(full_name) <> ''
    AND phone_number ~ '^\+223[0-9]{8}$'
    AND (
      (role = 'client' AND est_client IS TRUE AND est_conducteur IS NOT TRUE AND vehicle_type IS NULL)
      OR
      (role = 'driver' AND est_conducteur IS TRUE AND est_client IS NOT TRUE AND vehicle_type IN ('moto', 'taxi_voiture'))
    )
  );

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'profiles'
      AND column_name = 'code_parrainage'
  ) THEN
    EXECUTE '
      UPDATE public.profiles
      SET referral_code = code_parrainage
      WHERE referral_code IS NULL
        AND code_parrainage IS NOT NULL
    ';
  END IF;
END;
$$;

WITH duplicate_codes AS (
  SELECT id, row_number() OVER (PARTITION BY upper(referral_code) ORDER BY id) AS position
  FROM public.profiles
  WHERE referral_code IS NOT NULL
)
UPDATE public.profiles AS profile
SET referral_code = NULL
FROM duplicate_codes
WHERE duplicate_codes.id = profile.id
  AND duplicate_codes.position > 1;

CREATE OR REPLACE FUNCTION public.generate_profile_referral_code()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_code text;
BEGIN
  LOOP
    v_code := 'TEL-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
    EXIT WHEN NOT EXISTS (
      SELECT 1
      FROM public.profiles AS profile
      WHERE upper(profile.referral_code) = v_code
    );
  END LOOP;
  RETURN v_code;
END;
$$;

UPDATE public.profiles
SET referral_code = public.generate_profile_referral_code()
WHERE referral_code IS NULL OR btrim(referral_code) = '';

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'profiles'
      AND column_name = 'parraine_par'
  ) THEN
    EXECUTE '
      UPDATE public.profiles AS filleul
      SET referred_by = parrain.id
      FROM public.profiles AS parrain
      WHERE filleul.referred_by IS NULL
        AND NULLIF(btrim(filleul.parraine_par), '''') IS NOT NULL
        AND upper(parrain.referral_code) = upper(btrim(filleul.parraine_par))
        AND parrain.id <> filleul.id
    ';
  END IF;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS profiles_referral_code_unique_idx
  ON public.profiles (upper(referral_code))
  WHERE referral_code IS NOT NULL;

CREATE OR REPLACE FUNCTION public.ensure_profile_referral_code()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.referral_code IS NULL OR btrim(NEW.referral_code) = '' THEN
    NEW.referral_code := public.generate_profile_referral_code();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS profiles_ensure_referral_code ON public.profiles;
CREATE TRIGGER profiles_ensure_referral_code
  BEFORE INSERT ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.ensure_profile_referral_code();

REVOKE ALL ON FUNCTION public.generate_profile_referral_code() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ensure_profile_referral_code() FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.parrainage_recompenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parrain_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  filleul_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  type_filleul text NOT NULL CHECK (type_filleul IN ('client', 'conducteur')),
  jours_gagnes integer NOT NULL CHECK (jours_gagnes IN (2, 10)),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT parrainage_recompenses_filleul_type_unique
    UNIQUE (parrain_id, filleul_id, type_filleul),
  CONSTRAINT parrainage_recompenses_days_match_type
    CHECK (
      (type_filleul = 'client' AND jours_gagnes = 2)
      OR (type_filleul = 'conducteur' AND jours_gagnes = 10)
    )
);

ALTER TABLE public.parrainage_recompenses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.parrainage_recompenses FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.parrainage_recompenses TO authenticated;

DROP POLICY IF EXISTS parrainage_recompenses_owner_select ON public.parrainage_recompenses;
CREATE POLICY parrainage_recompenses_owner_select
  ON public.parrainage_recompenses
  FOR SELECT
  TO authenticated
  USING (parrain_id = auth.uid());

CREATE OR REPLACE FUNCTION public.credit_referral_reward(
  p_filleul_id uuid,
  p_type_filleul text,
  p_jours integer
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_parrain_id uuid;
BEGIN
  IF p_type_filleul IS NULL
    OR p_jours IS NULL
    OR p_type_filleul NOT IN ('client', 'conducteur')
    OR (p_type_filleul = 'client' AND p_jours <> 2)
    OR (p_type_filleul = 'conducteur' AND p_jours <> 10) THEN
    RAISE EXCEPTION 'Type de parrainage ou nombre de jours invalide.';
  END IF;

  SELECT profile.referred_by
  INTO v_parrain_id
  FROM public.profiles AS profile
  WHERE profile.id = p_filleul_id
    AND (
      (p_type_filleul = 'client' AND (profile.est_client IS TRUE OR profile.role IN ('client', 'admin')))
      OR
      (p_type_filleul = 'conducteur' AND (profile.est_conducteur IS TRUE OR profile.role IN ('driver', 'conducteur')))
    )
  FOR UPDATE;

  IF NOT FOUND OR v_parrain_id IS NULL OR v_parrain_id = p_filleul_id THEN
    RETURN false;
  END IF;

  INSERT INTO public.parrainage_recompenses (
    parrain_id,
    filleul_id,
    type_filleul,
    jours_gagnes
  )
  VALUES (v_parrain_id, p_filleul_id, p_type_filleul, p_jours)
  ON CONFLICT (parrain_id, filleul_id, type_filleul) DO NOTHING;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  UPDATE public.profiles
  SET referral_bonus_days = COALESCE(referral_bonus_days, 0) + p_jours,
      subscription_expires_at = CASE
        WHEN subscription_status = 'active'
          AND subscription_expires_at > now()
          THEN subscription_expires_at + (p_jours * interval '1 day')
        ELSE subscription_expires_at
      END
  WHERE id = v_parrain_id;

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.credit_referral_reward(uuid, text, integer) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.award_first_completed_client_course()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.statut <> 'terminee' OR OLD.statut = 'terminee' THEN
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.courses AS earlier_course
    WHERE earlier_course.client_id = NEW.client_id
      AND earlier_course.id <> NEW.id
      AND earlier_course.statut = 'terminee'
  ) THEN
    RETURN NEW;
  END IF;

  PERFORM public.credit_referral_reward(NEW.client_id, 'client', 2);
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.award_first_completed_client_course() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS courses_award_first_client_referral ON public.courses;
CREATE TRIGGER courses_award_first_client_referral
  AFTER UPDATE OF statut ON public.courses
  FOR EACH ROW
  WHEN (OLD.statut IS DISTINCT FROM NEW.statut AND NEW.statut = 'terminee')
  EXECUTE FUNCTION public.award_first_completed_client_course();

DO $$
BEGIN
  IF to_regprocedure('public.apply_referral_code(text)') IS NULL THEN
    EXECUTE $create_function$
      CREATE FUNCTION public.apply_referral_code(p_code text)
      RETURNS jsonb
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path = public, pg_temp
      AS $function$
      DECLARE
        v_parrain_id uuid;
        v_current_parrain_id uuid;
      BEGIN
        IF auth.uid() IS NULL THEN
          RAISE EXCEPTION 'Une session authentifiée est requise.';
        END IF;
        IF p_code IS NULL OR btrim(p_code) = '' THEN
          RAISE EXCEPTION 'Saisissez un code de parrainage.';
        END IF;

        SELECT profile.id
        INTO v_parrain_id
        FROM public.profiles AS profile
        WHERE upper(profile.referral_code) = upper(btrim(p_code))
          AND profile.id <> auth.uid()
        FOR UPDATE;

        IF NOT FOUND THEN
          RAISE EXCEPTION 'Code de parrainage invalide.';
        END IF;

        SELECT profile.referred_by
        INTO v_current_parrain_id
        FROM public.profiles AS profile
        WHERE profile.id = auth.uid()
        FOR UPDATE;

        IF NOT FOUND THEN
          RAISE EXCEPTION 'Profil utilisateur introuvable.';
        END IF;
        IF v_current_parrain_id IS NOT NULL THEN
          RAISE EXCEPTION 'Un code de parrainage est déjà associé à ce compte.';
        END IF;

        UPDATE public.profiles
        SET referred_by = v_parrain_id
        WHERE id = auth.uid()
          AND referred_by IS NULL;

        IF NOT FOUND THEN
          RAISE EXCEPTION 'Le code de parrainage n’a pas pu être associé au compte.';
        END IF;

        RETURN jsonb_build_object('success', true, 'referrer_id', v_parrain_id);
      END;
      $function$;
    $create_function$;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.apply_referral_code(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_referral_code(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_extend_subscription_30_days(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.profiles AS admin_profile
    WHERE admin_profile.id = auth.uid()
      AND admin_profile.role = 'admin'
  ) THEN
    RAISE EXCEPTION 'Accès réservé aux administrateurs.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.profiles AS driver_profile
  SET subscription_status = 'active',
      subscription_expires_at = GREATEST(
        CASE
          WHEN driver_profile.subscription_status = 'active'
            THEN COALESCE(driver_profile.subscription_expires_at, now())
          ELSE now()
        END,
        now()
      ) + interval '30 days'
  WHERE driver_profile.id = p_user_id
    AND (
      driver_profile.role IN ('driver', 'conducteur')
      OR driver_profile.est_conducteur IS TRUE
    );

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profil conducteur introuvable.';
  END IF;

  PERFORM public.credit_referral_reward(p_user_id, 'conducteur', 10);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_extend_subscription_30_days(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_extend_subscription_30_days(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
