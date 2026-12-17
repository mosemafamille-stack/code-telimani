BEGIN;

CREATE TABLE IF NOT EXISTS public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  transaction_id text NOT NULL UNIQUE,
  amount integer NOT NULL CHECK (amount = 2000),
  currency text NOT NULL CHECK (currency = 'XOF'),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'completed', 'failed')),
  payment_method text,
  raw_webhook jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

CREATE INDEX IF NOT EXISTS payments_user_created_at_idx
  ON public.payments(user_id, created_at DESC);

ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.payments FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.payments TO service_role;

DROP FUNCTION IF EXISTS public.activate_driver_subscription(text, text, jsonb);
CREATE OR REPLACE FUNCTION public.activate_driver_subscription(
  p_transaction_ref text,
  p_payment_method text,
  p_raw_webhook jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_payment public.payments%ROWTYPE;
  v_provider text;
  v_expires_at timestamptz;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Activation réservée au webhook de paiement.' USING ERRCODE = '42501';
  END IF;

  SELECT payment.*
  INTO v_payment
  FROM public.payments AS payment
  WHERE payment.transaction_id = p_transaction_ref
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Référence de paiement introuvable.';
  END IF;
  IF v_payment.status = 'completed' THEN
    RETURN jsonb_build_object('success', true, 'already_processed', true);
  END IF;
  IF v_payment.status <> 'pending'
    OR v_payment.amount <> 2000
    OR v_payment.currency <> 'XOF' THEN
    RAISE EXCEPTION 'Le paiement ne peut pas activer un abonnement.';
  END IF;
  IF p_payment_method IS NOT NULL AND length(p_payment_method) > 100 THEN
    RAISE EXCEPTION 'Mode de paiement invalide.';
  END IF;

  v_provider := CASE
    WHEN lower(COALESCE(p_payment_method, '')) LIKE '%wave%' THEN 'wave'
    WHEN lower(COALESCE(p_payment_method, '')) LIKE '%orange%' THEN 'orange_money'
    ELSE NULL
  END;

  UPDATE public.profiles AS profile
  SET subscription_status = 'active',
      subscription_expires_at = GREATEST(
        CASE
          WHEN profile.subscription_status = 'active'
            THEN COALESCE(profile.subscription_expires_at, now())
          ELSE now()
        END,
        now()
      ) + interval '30 days',
      last_payment_provider = COALESCE(v_provider, profile.last_payment_provider)
  WHERE profile.id = v_payment.user_id
    AND profile.role IN ('driver', 'conducteur')
  RETURNING profile.subscription_expires_at INTO v_expires_at;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Seul un conducteur peut recevoir cet abonnement.';
  END IF;

  UPDATE public.payments
  SET status = 'completed',
      payment_method = p_payment_method,
      raw_webhook = p_raw_webhook,
      completed_at = now(),
      updated_at = now()
  WHERE id = v_payment.id;

  RETURN jsonb_build_object(
    'success', true,
    'already_processed', false,
    'subscription_expires_at', v_expires_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_add_driver_subscription_days(
  p_profile_id uuid
)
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
  WHERE driver_profile.id = p_profile_id
    AND driver_profile.role IN ('driver', 'conducteur');

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profil conducteur introuvable.';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.activate_driver_subscription(text, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_add_driver_subscription_days(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.activate_driver_subscription(text, text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_add_driver_subscription_days(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
