BEGIN;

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
      OR driver_profile.est_conducteur
    );

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profil conducteur introuvable.';
  END IF;

  IF to_regprocedure('public.credit_referral_reward(uuid,text,integer)') IS NOT NULL THEN
    PERFORM public.credit_referral_reward(p_user_id, 'conducteur', 10);
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_extend_subscription_30_days(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_extend_subscription_30_days(uuid) TO authenticated;

COMMIT;
