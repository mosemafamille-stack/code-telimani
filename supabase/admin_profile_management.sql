BEGIN;

DROP FUNCTION IF EXISTS public.admin_list_profiles();

CREATE OR REPLACE FUNCTION public.admin_list_profiles()
RETURNS TABLE (
  id uuid,
  full_name text,
  role text,
  est_client boolean,
  est_conducteur boolean,
  phone_number text,
  vehicle_type text,
  subscription_status text,
  subscription_expires_at timestamptz,
  last_payment_provider text
)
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

  RETURN QUERY
  SELECT
    profile.id,
    profile.full_name::text,
    profile.role::text,
    profile.est_client,
    profile.est_conducteur,
    profile.phone_number::text,
    profile.vehicle_type::text,
    profile.subscription_status::text,
    profile.subscription_expires_at,
    profile.last_payment_provider::text
  FROM public.profiles AS profile
  ORDER BY profile.full_name, profile.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_update_profile_role(
  p_profile_id uuid,
  p_role text,
  p_vehicle_type text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_current_vehicle_type text;
  v_is_driver boolean;
  v_vehicle_type text;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.profiles AS admin_profile
    WHERE admin_profile.id = auth.uid()
      AND admin_profile.role = 'admin'
  ) THEN
    RAISE EXCEPTION 'Accès réservé aux administrateurs.' USING ERRCODE = '42501';
  END IF;

  IF p_role IS NULL OR p_role NOT IN ('client', 'driver', 'admin') THEN
    RAISE EXCEPTION 'Rôle invalide.';
  END IF;
  IF p_vehicle_type IS NOT NULL AND p_vehicle_type NOT IN ('moto', 'taxi_voiture') THEN
    RAISE EXCEPTION 'Type de véhicule invalide.';
  END IF;

  SELECT profile.vehicle_type, profile.est_conducteur
  INTO v_current_vehicle_type, v_is_driver
  FROM public.profiles AS profile
  WHERE profile.id = p_profile_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profil introuvable.';
  END IF;

  v_vehicle_type := CASE p_role
    WHEN 'client' THEN CASE
      WHEN v_is_driver THEN COALESCE(p_vehicle_type, v_current_vehicle_type)
      ELSE NULL
    END
    WHEN 'driver' THEN COALESCE(p_vehicle_type, v_current_vehicle_type, 'moto')
    ELSE COALESCE(p_vehicle_type, v_current_vehicle_type)
  END;

  UPDATE public.profiles AS profile
  SET role = p_role,
      est_client = CASE WHEN p_role = 'client' THEN true ELSE profile.est_client END,
      est_conducteur = CASE WHEN p_role = 'driver' THEN true ELSE profile.est_conducteur END,
      vehicle_type = v_vehicle_type,
      subscription_status = CASE
        WHEN p_role = 'driver' OR profile.est_conducteur THEN profile.subscription_status
        ELSE 'inactive'
      END,
      subscription_expires_at = CASE
        WHEN p_role = 'driver' OR profile.est_conducteur THEN profile.subscription_expires_at
        ELSE NULL
      END
  WHERE profile.id = p_profile_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_set_driver_subscription(
  p_profile_id uuid,
  p_enabled boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role text;
  v_is_driver boolean;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.profiles AS admin_profile
    WHERE admin_profile.id = auth.uid()
      AND admin_profile.role = 'admin'
  ) THEN
    RAISE EXCEPTION 'Accès réservé aux administrateurs.' USING ERRCODE = '42501';
  END IF;

  SELECT profile.role::text, profile.est_conducteur
  INTO v_role, v_is_driver
  FROM public.profiles AS profile
  WHERE profile.id = p_profile_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profil introuvable.';
  END IF;
  IF v_role NOT IN ('driver', 'conducteur') AND NOT v_is_driver THEN
    RAISE EXCEPTION 'Seuls les conducteurs peuvent avoir un abonnement.';
  END IF;

  UPDATE public.profiles AS profile
  SET subscription_status = CASE WHEN p_enabled THEN 'active' ELSE 'inactive' END,
      subscription_expires_at = CASE
        WHEN p_enabled THEN now() + interval '30 days'
        ELSE NULL
      END
  WHERE profile.id = p_profile_id;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_profiles() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_update_profile_role(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_set_driver_subscription(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_profiles() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_profile_role(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_driver_subscription(uuid, boolean) TO authenticated;

COMMIT;
