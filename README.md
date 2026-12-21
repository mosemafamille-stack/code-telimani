# Code Télimani

Interface mobile-first pour réserver un Télimani (moto) ou un taxi voiture à Bamako.

## Architecture de l’interface

- `src/App.tsx` assemble l’accueil client et l’espace conducteur, organisé en onglets « Accueil » et « GPS Map ».
- `src/components/Header.tsx` affiche la marque textuelle et la localisation.
- `src/components/Onboarding.tsx` guide le premier lancement, valide le profil et les coordonnées, puis soumet le compte.
- `src/lib/supabaseClient.ts` initialise le client Supabase depuis les variables Vite, inscrit les profils et gère les courses dans `courses`.
- `src/components/LiveMapTracking.tsx` affiche les fonds OpenStreetMap ou satellite Esri, les itinéraires et les positions GPS en direct.
- `src/components/DriverRideRequest.tsx` affiche une demande de course au conducteur et gère son acceptation ou son refus.
- `src/components/ClientRideTracking.tsx` suit les changements de statut en temps réel (avec repli polling) et permet au client d’annuler ou de relancer une demande.
- `src/components/RideForm.tsx` permet de choisir le type de véhicule et de rechercher des lieux en Afrique via Photon ou de saisir librement le départ et l’arrivée.
- `src/components/BottomNav.tsx` fournit la navigation compacte sur smartphone.
- `src/types.ts` définit les données partagées pour une course et un trajet enregistré.
- `vite.config.ts` configure l’application PWA installable, son service worker est généré par `vite-plugin-pwa` et son manifeste est servi depuis `public/manifest.json`.
- `src/index.css` charge Tailwind CSS et définit les bases globales.

L’interface est conçue d’abord pour les petits écrans, avec une navigation « Accueil » / « Carte » côté client et « Accueil » / « GPS Map » côté conducteur. La carte n’affiche aucun marqueur de position avant l’acquisition GPS et est redimensionnée à son ouverture.
L’écran d’accueil propose « Connexion » et « Créer un compte »; la création permet de choisir Client, Conducteur moto (Télimani) ou Conducteur voiture (Taxi). Le numéro est composé de l’indicatif fixe `+223` et de huit chiffres.
Un compte `admin` vérifié peut utiliser le sélecteur de vues pour accéder aux espaces Client et Conducteur en plus de la gestion admin. Dans l’espace Conducteur, il choisit le véhicule à utiliser; les politiques et fonctions Supabase doivent inclure le rôle `admin` pour les actions qu’il exécute.

Copiez `.env.example` vers `.env.local`, puis configurez `VITE_SUPABASE_URL` et `VITE_SUPABASE_ANON_KEY`. `VITE_SUPABASE_URL` doit être l’URL racine du projet, sans chemin `/auth/v1` ou `/rest/v1`. Activez le fournisseur Phone dans Supabase Auth et désactivez la confirmation du téléphone pour créer et connecter les comptes par numéro et mot de passe sans fournisseur SMS. Les nouveaux comptes utilisent `signUp({ phone, password })`; la connexion accepte un email complet ou un numéro de téléphone via `signInWithPassword`. Les anciens comptes anonymes doivent être liés à leur numéro et à un mot de passe depuis leur session d’origine avant la déconnexion; l’application affiche un formulaire pour le faire. Un compte anonyme perdu ne peut pas être récupéré de façon sûre avec un numéro non vérifié.

La table `public.profiles` doit exposer `id`, `full_name`, `phone_number`, `role` (texte, valeurs `client`, `driver` ou `admin`), `vehicle_type` (`moto` ou `taxi_voiture` pour un conducteur), `device_id`, `parraine_par`, `abonnement_expire_le`, `code_parrainage`, `subscription_status`, `subscription_expires_at` et `last_payment_provider`. `role` doit être non nul, `id` doit correspondre à `auth.uid()` et `phone_number` doit être unique. Les clients n’ont pas besoin d’abonnement; les conducteurs doivent avoir `subscription_status = 'active'` et une date `subscription_expires_at` future pour recevoir des courses. Les politiques RLS doivent réserver la lecture et l’insertion du profil à son identité authentifiée (`auth.uid() = id`), avec les accès administrateur accordés uniquement par les RPC prévues. Un identifiant permanent `telimani_device_id` est conservé dans le stockage local du navigateur. N’utilisez jamais de clé secrète Supabase côté client.

La table `public.courses` doit exposer les colonnes `id`, `depart`, `depart_lat`, `depart_lng`, `destination`, `destination_lat`, `destination_lng`, `conducteur_lat`, `conducteur_lng`, `conducteur_position_updated_at`, `client_lat`, `client_lng`, `client_position_updated_at`, `prix_propose`, `client_nom`, `client_telephone`, `client_id`, `conducteur_id`, `statut`, `refused_by` et `vehicle_type`; le type/enum de `statut` doit autoriser `en_attente`, `acceptee`, `en_cours`, `terminee`, `annulee` et `aucun_conducteur`. Activez également `public.courses` dans la publication Realtime de Supabase.

Ajoutez les colonnes GPS si elles n’existent pas encore :

```sql
ALTER TABLE public.courses
  ADD COLUMN IF NOT EXISTS depart_lat double precision,
  ADD COLUMN IF NOT EXISTS depart_lng double precision,
  ADD COLUMN IF NOT EXISTS destination_lat double precision,
  ADD COLUMN IF NOT EXISTS destination_lng double precision,
  ADD COLUMN IF NOT EXISTS conducteur_lat double precision,
  ADD COLUMN IF NOT EXISTS conducteur_lng double precision,
  ADD COLUMN IF NOT EXISTS conducteur_position_updated_at timestamptz,
  ADD COLUMN IF NOT EXISTS client_lat double precision,
  ADD COLUMN IF NOT EXISTS client_lng double precision,
  ADD COLUMN IF NOT EXISTS client_position_updated_at timestamptz;
```

Les lieux choisis dans la recherche Photon enregistrent leurs coordonnées dans ces colonnes. Aucun point par défaut ou coordonnée de quartier ne remplace une coordonnée absente; les marqueurs de départ et de destination ne s’affichent que si le lieu possède des coordonnées explicites.

Le client crée une course avec le statut `en_attente` et la suit par Realtime ainsi que par polling toutes les cinq secondes. Si elle reste en attente 90 secondes, le client marque la demande `aucun_conducteur`. Pendant les statuts `acceptee` et `en_cours`, le client publie uniquement les coordonnées GPS valides du navigateur par `update_client_course_location`; le conducteur reçoit les changements de la course active par Realtime et relit la ligne toutes les trois secondes. Le conducteur peut accepter (`acceptee` avec son `conducteur_id`), démarrer (`en_cours`) puis terminer (`terminee`) la course. Un refus est enregistré dans `refused_by`; la demande est masquée pour ce conducteur et passe à `aucun_conducteur` quand tous les profils `conducteur` l’ont refusée. La table `profiles` ne comporte actuellement aucun champ de présence/en ligne : tous les profils de rôle `conducteur` sont donc comptés comme disponibles. Si votre base utilise un type enum pour `courses.statut`, ajoutez d’abord la valeur `aucun_conducteur` à ce type (dans une requête SQL séparée, en remplaçant `<type_de_statut>` par son nom réel):

```sql
ALTER TYPE public.<type_de_statut> ADD VALUE IF NOT EXISTS 'aucun_conducteur';
```

Exécutez ensuite la migration suivante dans Supabase SQL Editor. Les fonctions verrouillent la course pendant un refus, valident le rôle de l’appelant, ne modifient que les demandes en attente et ne révèlent les coordonnées d’un conducteur qu’au client de sa course acceptée. Les politiques RLS existantes doivent toujours permettre à un conducteur de lire les demandes en attente et doivent laisser les transitions ordinaires réservées à leur acteur.

```sql
ALTER TABLE public.courses
  ADD COLUMN IF NOT EXISTS refused_by uuid[] NOT NULL DEFAULT '{}';

CREATE OR REPLACE FUNCTION public.refuse_course(p_course_id uuid)
RETURNS public.courses
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_course public.courses%ROWTYPE;
  v_remaining bigint;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role IN ('driver', 'conducteur', 'admin')
  ) THEN
    RAISE EXCEPTION 'Seul un conducteur peut refuser une course.';
  END IF;

  SELECT * INTO v_course
  FROM public.courses
  WHERE id = p_course_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Course introuvable.';
  END IF;
  IF v_course.statut <> 'en_attente' THEN
    RAISE EXCEPTION 'Cette course n’est plus en attente.';
  END IF;
  IF auth.uid() = ANY(COALESCE(v_course.refused_by, '{}'::uuid[])) THEN
    RETURN v_course;
  END IF;

  UPDATE public.courses
  SET refused_by = array_append(COALESCE(v_course.refused_by, '{}'::uuid[]), auth.uid())
  WHERE id = p_course_id
  RETURNING * INTO v_course;

  SELECT count(*) INTO v_remaining
  FROM public.profiles
  WHERE role IN ('driver', 'conducteur')
    AND id <> ALL(v_course.refused_by);

  IF v_remaining = 0 THEN
    UPDATE public.courses
    SET statut = 'aucun_conducteur'
    WHERE id = p_course_id
    RETURNING * INTO v_course;
  END IF;

  RETURN v_course;
END;
$$;

CREATE OR REPLACE FUNCTION public.expire_course_if_pending(p_course_id uuid)
RETURNS public.courses
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_course public.courses%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Une session authentifiée est requise.';
  END IF;

  SELECT * INTO v_course
  FROM public.courses
  WHERE id = p_course_id AND client_id = auth.uid()
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Course introuvable pour ce client.';
  END IF;

  IF v_course.statut = 'en_attente' THEN
    UPDATE public.courses
    SET statut = 'aucun_conducteur'
    WHERE id = p_course_id
    RETURNING * INTO v_course;
  END IF;

  RETURN v_course;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_course_driver_contact(p_course_id uuid)
RETURNS TABLE(driver_name text, driver_phone text)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p.full_name, p.phone_number
  FROM public.courses c
  JOIN public.profiles p ON p.id = c.conducteur_id
  WHERE c.id = p_course_id
    AND c.client_id = auth.uid()
    AND c.statut IN ('acceptee', 'en_cours')
$$;

CREATE OR REPLACE FUNCTION public.update_driver_course_location(
  p_course_id uuid,
  p_latitude double precision,
  p_longitude double precision
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_latitude IS NULL OR p_latitude NOT BETWEEN -90 AND 90
    OR p_longitude IS NULL OR p_longitude NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION 'Coordonnées GPS invalides.';
  END IF;

  UPDATE public.courses
  SET conducteur_lat = p_latitude,
      conducteur_lng = p_longitude,
      conducteur_position_updated_at = now()
  WHERE id = p_course_id
    AND conducteur_id = auth.uid()
    AND statut IN ('acceptee', 'en_cours');

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cette course active n’appartient pas à ce conducteur.';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_client_course_location(
  p_course_id uuid,
  p_latitude double precision,
  p_longitude double precision
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_latitude IS NULL OR p_latitude NOT BETWEEN -90 AND 90
    OR p_longitude IS NULL OR p_longitude NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION 'Coordonnées GPS invalides.';
  END IF;

  UPDATE public.courses
  SET client_lat = p_latitude,
      client_lng = p_longitude,
      client_position_updated_at = now()
  WHERE id = p_course_id
    AND client_id = auth.uid()
    AND statut IN ('acceptee', 'en_cours');

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cette course active n’appartient pas à ce client.';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.refuse_course(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.expire_course_if_pending(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_course_driver_contact(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_driver_course_location(uuid, double precision, double precision) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_client_course_location(uuid, double precision, double precision) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.refuse_course(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.expire_course_if_pending(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_course_driver_contact(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_driver_course_location(uuid, double precision, double precision) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_client_course_location(uuid, double precision, double precision) TO authenticated;
```

Les lieux sont recherchés sur demande via le géocodeur ouvert Photon, et les champs saisis restent libres. Les écrans client et conducteur suivent le GPS matériel avec `watchPosition` (`enableHighAccuracy: true`, `maximumAge: 0`, `timeout: 15000`). La première lecture forcée `getCurrentPosition` accepte une position en cache de moins de dix secondes; les lectures suivantes gardent `maximumAge: 0` et un délai de 15 secondes. Un `getCurrentPosition` de secours est lancé toutes les cinq secondes et au retour de l’onglet au premier plan; le bouton « Actualiser ma position » sur la carte déclenche une nouvelle lecture haute précision. Chaque position réellement reçue suit les mêmes mises à jour Supabase que `watchPosition`. En cas de panne GPS, la carte se centre sur la dernière position enregistrée ou sur Bamako par défaut, sans afficher ce centre approximatif comme marqueur ni l’envoyer à Supabase; un avertissement discret indique que le GPS est attendu. Le conducteur publie chaque position réelle avec `update_driver_presence`; pendant une course acceptée/en cours, chaque appareil transmet aussi sa position réelle à la course. Le client actualise les conducteurs proches à chaque position et au moins toutes les cinq secondes. `public.courses` doit être activée dans Realtime pour diffuser les changements et positions de course. Le navigateur doit être en contexte sécurisé (HTTPS) et l’utilisateur doit autoriser la géolocalisation.

Le conducteur doit appuyer sur « Passer en ligne » avec un abonnement actif pour publier sa présence; « Passer hors ligne » arrête les mises à jour de disponibilité (une présence expire après 45 secondes). Ce premier geste active aussi le son Web Audio. Une nouvelle demande reçue en ligne déclenche une sonnerie synthétisée de six secondes et une vibration sur les appareils compatibles; le test de volume est dans Profil. Le panneau d’abonnement propose le paiement Orange Money par code USSD prérempli ou la copie du numéro Wave.

Pendant une course acceptée ou en cours, les marqueurs reposent uniquement sur les positions GPS fraîches des participants (colonnes GPS de `courses`, position locale du client et RPC `get_course_driver_presence` en repli), jamais sur les coordonnées d’adresses. Les deux écrans demandent à OSRM l’itinéraire routier du conducteur vers le client, avec distance et durée restantes; si OSRM échoue, une ligne directe pointillée indique le repli sans inventer d’estimation. Le premier affichage ajuste la carte pour contenir les deux positions. Chaque écran écoute aussi les événements Realtime `UPDATE` de la ligne `courses` filtrée par l’identifiant de la course active.

Quand le statut devient `aucun_conducteur`, l’écran d’attente s’arrête et le client peut relancer une demande. Le conducteur accepte (`acceptee` avec son `conducteur_id`), démarre (`en_cours`) puis termine (`terminee`) la course. Configurez les politiques RLS afin d’autoriser les transitions uniquement à l’acteur concerné. Supabase Realtime doit diffuser les changements de `public.courses`.

## Présence GPS et conducteurs proches

Exécutez cette migration dans Supabase SQL Editor. Un conducteur est considéré disponible si sa session transmet une position datant de moins de 45 secondes. La table n’est pas lisible directement : le client authentifié ne reçoit via RPC que les conducteurs à moins de 5 km de sa position. Le GPS du client n’est utilisé pour ce calcul que dans son navigateur; sa position précise reste transmise à la course uniquement après acceptation. Les demandes entrantes du conducteur sont triées par distance au point de départ enregistré.

```sql
CREATE TABLE IF NOT EXISTS public.driver_presence (
  driver_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  latitude double precision NOT NULL,
  longitude double precision NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS driver_presence_updated_at_idx
  ON public.driver_presence (updated_at DESC);

ALTER TABLE public.driver_presence ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.driver_presence FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.update_driver_presence(
  p_latitude double precision,
  p_longitude double precision
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'conducteur'
  ) THEN
    RAISE EXCEPTION 'Seul un conducteur authentifié peut publier sa position.';
  END IF;
  IF p_latitude IS NULL OR p_latitude NOT BETWEEN -90 AND 90
    OR p_longitude IS NULL OR p_longitude NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION 'Coordonnées GPS invalides.';
  END IF;

  INSERT INTO public.driver_presence (driver_id, latitude, longitude, updated_at)
  VALUES (auth.uid(), p_latitude, p_longitude, now())
  ON CONFLICT (driver_id) DO UPDATE
  SET latitude = EXCLUDED.latitude,
      longitude = EXCLUDED.longitude,
      updated_at = EXCLUDED.updated_at;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_nearby_drivers(
  p_latitude double precision,
  p_longitude double precision,
  p_max_distance_km double precision
)
RETURNS TABLE (
  driver_id uuid,
  latitude double precision,
  longitude double precision,
  updated_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_max_distance_km IS NULL OR p_max_distance_km <= 0 OR p_max_distance_km > 5 THEN
    RAISE EXCEPTION 'La distance de recherche doit être supérieure à zéro et inférieure ou égale à 5 km.';
  END IF;
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'client'
  ) THEN
    RAISE EXCEPTION 'Seul un client authentifié peut rechercher les conducteurs proches.';
  END IF;
  IF p_latitude IS NULL OR p_latitude NOT BETWEEN -90 AND 90
    OR p_longitude IS NULL OR p_longitude NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION 'Coordonnées GPS invalides.';
  END IF;

  RETURN QUERY
  SELECT presence.driver_id, presence.latitude, presence.longitude, presence.updated_at
  FROM public.driver_presence AS presence
  JOIN public.profiles AS driver ON driver.id = presence.driver_id
  WHERE driver.role = 'conducteur'
    AND presence.updated_at >= now() - interval '45 seconds'
    AND 2 * 6371.0088 * asin(sqrt(least(
      1.0,
      sin(radians(presence.latitude - p_latitude) / 2) ^ 2
        + cos(radians(p_latitude)) * cos(radians(presence.latitude))
        * sin(radians(presence.longitude - p_longitude) / 2) ^ 2
    ))) < p_max_distance_km;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_course_driver_presence(p_course_id uuid)
RETURNS TABLE (
  driver_id uuid,
  latitude double precision,
  longitude double precision,
  updated_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.courses
    WHERE id = p_course_id
      AND (client_id = auth.uid() OR conducteur_id = auth.uid())
      AND statut IN ('acceptee', 'en_cours')
  ) THEN
    RAISE EXCEPTION 'Vous ne participez pas à cette course active.';
  END IF;

  RETURN QUERY
  SELECT presence.driver_id, presence.latitude, presence.longitude, presence.updated_at
  FROM public.courses AS course
  JOIN public.driver_presence AS presence ON presence.driver_id = course.conducteur_id
  WHERE course.id = p_course_id
    AND (course.client_id = auth.uid() OR course.conducteur_id = auth.uid())
    AND course.statut IN ('acceptee', 'en_cours')
    AND presence.updated_at >= now() - interval '45 seconds';
END;
$$;

DROP FUNCTION IF EXISTS public.get_nearby_drivers(double precision, double precision);
REVOKE ALL ON FUNCTION public.update_driver_presence(double precision, double precision) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_nearby_drivers(double precision, double precision, double precision) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_course_driver_presence(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_driver_presence(double precision, double precision) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_nearby_drivers(double precision, double precision, double precision) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_course_driver_presence(uuid) TO authenticated;
```

Après la migration de présence GPS, exécutez [`supabase/nearby_course_availability.sql`](./supabase/nearby_course_availability.sql), puis [`supabase/courses_rls_realtime.sql`](./supabase/courses_rls_realtime.sql). La première ajoute `vehicle_type` aux profils, aux courses et aux présences (valeurs `moto` ou `taxi_voiture`), attribue `moto` aux conducteurs existants, et remplace les RPC de présence et de recherche proche pour filtrer sur le véhicule fixe du profil. La migration RLS suivante ne diffuse aux conducteurs que les courses correspondant à leur véhicule. La migration inclut aussi une RPC réservée aux conducteurs qui renvoie le nombre de conducteurs éligibles dans un rayon de 5 km autour du départ ainsi que la distance du plus proche, sans exposer leurs coordonnées. Les conducteurs déjà engagés sur une course, expirés, inactifs depuis 45 secondes, ayant refusé la demande ou proposant un autre type de véhicule ne comptent pas comme disponibles. La course est prioritaire pour le conducteur disponible le plus proche; au-delà de 5 km, elle n’est proposée qu’en dernier recours, lorsque ce nombre est nul.

## Abonnements conducteur manuels

Les clients utilisent l’application gratuitement. Les conducteurs envoient 2 000 FCFA par Orange Money ou Wave au `+223 75 62 28 12`, puis attendent l’activation par un administrateur. L’accès conducteur est actif uniquement si `subscription_status = 'active'` et si `subscription_expires_at` est une date future. Dans « Gestion Admin », l’action « +30 jours » active ou prolonge l’abonnement; aucun paiement en ligne n’est lancé depuis l’interface.

Dans le SQL Editor Supabase, exécutez [`supabase/nearby_course_availability.sql`](./supabase/nearby_course_availability.sql), [`supabase/admin_profile_management.sql`](./supabase/admin_profile_management.sql), puis [`supabase/admin_extend_subscription_30_days.sql`](./supabase/admin_extend_subscription_30_days.sql). La migration ajoute la RPC réservée aux administrateurs qui prolonge un abonnement conducteur de 30 jours.

Le formulaire repliable de code d’activation utilise la RPC existante `activate_driver_subscription(p_code)`. La migration de cette RPC n’est pas incluse dans ce dépôt; si elle n’est pas configurée dans Supabase, l’activation reste disponible depuis « Gestion Admin ».

Le navigateur du conducteur actualise sa présence GPS avec le type de véhicule enregistré sur son profil; une position devient automatiquement indisponible après 45 secondes sans actualisation. Le client recherche progressivement les conducteurs du type choisi autour du point de départ (2, 3 puis 5 km maximum), actualise la liste des marqueurs proches périodiquement, et affiche le nombre détecté. Le navigateur doit être en HTTPS et l’utilisateur doit autoriser la géolocalisation.

## RLS et Realtime de `courses`

Après avoir exécuté la migration de disponibilité décrite ci-dessus, exécutez [`supabase/courses_rls_realtime.sql`](./supabase/courses_rls_realtime.sql) dans le SQL Editor Supabase. La migration active RLS, autorise la lecture des courses propres au client, des courses affectées au conducteur et des demandes en attente correspondant au véhicule du conducteur, et ajoute `courses` à `supabase_realtime` si nécessaire.

Les positions ne sont volontairement pas modifiables directement par PostgREST : `authenticated` ne reçoit que les droits d’UPDATE sur `statut` et `conducteur_id`, tandis que les coordonnées passent par `update_client_course_location` et `update_driver_course_location`, qui vérifient le participant et l’état actif de la course. Un trigger borne les transitions directes de statut utilisées par l’application. N’ajoutez pas une politique générale d’UPDATE sur les participants, qui autoriserait aussi la modification d’autres colonnes.

Pour contrôler l’état installé, exécutez ces requêtes dans le SQL Editor :

```sql
SELECT relrowsecurity
FROM pg_class
WHERE oid = 'public.courses'::regclass;

SELECT policyname, permissive, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public' AND tablename = 'courses'
ORDER BY policyname;

SELECT pubname, schemaname, tablename
FROM pg_publication_tables
WHERE pubname = 'supabase_realtime'
  AND schemaname = 'public'
  AND tablename = 'courses';
```

La migration est idempotente pour ses propres politiques et l’adhésion à la publication. Les politiques restrictives qu’elle ajoute limitent également les anciennes politiques permissives, mais une autre politique restrictive déjà installée peut encore refuser l’accès et doit être vérifiée dans le résultat `pg_policies`.

## Démarrer en local

```sh
npm install
npm run dev
```
