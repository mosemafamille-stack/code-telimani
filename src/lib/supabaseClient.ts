import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { CourseStatus, RideRoute, UserProfile, UserRole, VehicleType } from '../types'
import type { DriverRideRequestData } from '../components/DriverRideRequest'

let supabaseClient: SupabaseClient | null = null
const deviceIdStorageKey = 'telimani_device_id'

export type ProfileRecord = UserProfile & {
  id: string
  abonnementExpireLe: string | null
  codeParrainage: string | null
  referral_code: string | null
  referred_by: string | null
  referral_bonus_days: number
}

export type ReferralCounts = {
  clients: number
  conducteurs: number
  bonusDays: number
  subscriptionExpiresAt: string | null
}

export type AdminPasswordReset = {
  fullName: string
  phone: string
  temporaryPassword: string
}

export type AdminProfileRecord = {
  id: string
  fullName: string
  role: UserRole
  estClient: boolean
  estConducteur: boolean
  phone: string | null
  vehicleType: VehicleType | null
  subscriptionStatus: 'active' | 'inactive' | 'expired' | null
  subscriptionExpiresAt: string | null
  lastPaymentProvider: 'orange_money' | 'wave' | null
}

export function getSubscriptionExpiryDate(value?: string | null): Date | null {
  if (!value) return null
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  const date = dateOnly
    ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]), 23, 59, 59, 999)
    : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

export function isDriverSubscriptionActive(profile: UserProfile, now = Date.now()): boolean {
  if (
    !(profile.est_conducteur ?? profile.role === 'driver') ||
    profile.subscription_status !== 'active'
  ) return false
  const expiryDate = profile.subscription_expires_at
    ? new Date(profile.subscription_expires_at).getTime()
    : Number.NaN
  return expiryDate > now
}

export async function activateDriverSubscription(code: string): Promise<{
  success: true
  expires_at: string
}> {
  const normalizedCode = code.trim()
  if (!normalizedCode) {
    throw new Error('Saisissez le code d’activation reçu par l’administrateur.')
  }

  const { data, error } = await getSupabaseClient().rpc('activate_driver_subscription', {
    p_code: normalizedCode,
  })
  const dataMessage = typeof data === 'object' &&
    data !== null &&
    'message' in data &&
    typeof data.message === 'string' &&
    data.message.trim()
    ? data.message
    : null
  if (error) {
    throw new Error(error.message || dataMessage || 'L’activation de l’abonnement a échoué.')
  }
  if (typeof data !== 'object' || data === null || !('success' in data)) {
    throw new Error('La réponse du serveur pour l’activation de l’abonnement est invalide.')
  }
  if (data.success === false) {
    throw new Error(dataMessage ?? 'L’activation de l’abonnement a échoué.')
  }
  if (data.success !== true) {
    throw new Error(dataMessage ?? 'La réponse du serveur pour l’activation de l’abonnement est invalide.')
  }
  if (typeof data.expires_at !== 'string' || !getSubscriptionExpiryDate(data.expires_at)) {
    throw new Error('Le serveur n’a pas renvoyé une date d’expiration valide.')
  }

  return { success: true, expires_at: data.expires_at }
}

function getSupabaseClient(): SupabaseClient {
  if (supabaseClient) return supabaseClient

  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim()
  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim()

  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error(
      'Supabase n’est pas configuré. Définissez VITE_SUPABASE_URL et VITE_SUPABASE_ANON_KEY.',
    )
  }

  supabaseClient = createClient(supabaseUrl.replace(/\/$/, ''), supabaseAnonKey)
  return supabaseClient
}

export type CoursePickupMedia = {
  path: string
  signedUrl: string
}

export function getCoursePickupMediaLocalStorageKey(courseId: string): string {
  return `code-telimani-pickup-media:${courseId}`
}

export async function uploadCoursePickupMedia(
  courseId: string,
  ownerId: string,
  file: File,
): Promise<CoursePickupMedia> {
  const bucketName = import.meta.env.VITE_SUPABASE_COURSE_MEDIA_BUCKET?.trim()
  if (!bucketName) {
    throw new Error('Aucun bucket de médias n’est configuré ; la note reste enregistrée sur cet appareil.')
  }
  const safeExtension = file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin'
  const path = `pickup-notes/${courseId}/${ownerId}/${crypto.randomUUID()}.${safeExtension}`
  const bucket = getSupabaseClient().storage.from(bucketName)
  const { error: uploadError } = await bucket.upload(path, file, {
    contentType: file.type || 'application/octet-stream',
    upsert: false,
  })
  if (uploadError) {
    throw new Error(`L’envoi du repère vers Supabase Storage a échoué : ${uploadError.message}`)
  }
  const { data, error } = await bucket.createSignedUrl(path, 60 * 60 * 24)
  if (error || !data?.signedUrl) {
    throw new Error(`Le repère a été envoyé, mais son lien de partage n’a pas pu être créé${error?.message ? ` : ${error.message}` : '.'}`)
  }
  return { path, signedUrl: data.signedUrl }
}

export async function getCoursePickupMedia(courseId: string): Promise<CoursePickupMedia[]> {
  const bucketName = import.meta.env.VITE_SUPABASE_COURSE_MEDIA_BUCKET?.trim()
  if (!bucketName) return []
  const bucket = getSupabaseClient().storage.from(bucketName)
  const { data, error } = await bucket.list(`pickup-notes/${courseId}`, {
    limit: 20,
    sortBy: { column: 'created_at', order: 'desc' },
  })
  if (error) {
    throw new Error(`Le chargement des repères partagés a échoué : ${error.message}`)
  }
  if (!data) return []

  const media: CoursePickupMedia[] = []
  const ownerFolders = data.filter((item) => item.id === null && item.name)
  for (const ownerFolder of ownerFolders) {
    const ownerPath = `pickup-notes/${courseId}/${ownerFolder.name}`
    const { data: files, error: filesError } = await bucket.list(ownerPath, {
      limit: 20,
      sortBy: { column: 'created_at', order: 'desc' },
    })
    if (filesError) {
      throw new Error(`Le chargement des repères partagés a échoué : ${filesError.message}`)
    }
    for (const file of files ?? []) {
      if (!file.name || file.id === null) continue
      const path = `${ownerPath}/${file.name}`
      const { data: signed, error: signedError } = await bucket.createSignedUrl(path, 60 * 60)
      if (signedError) {
        throw new Error(`La création du lien du repère a échoué : ${signedError.message}`)
      }
      if (signed?.signedUrl) media.push({ path, signedUrl: signed.signedUrl })
    }
  }
  return media
}

export async function removeCoursePickupMedia(courseId: string): Promise<void> {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(getCoursePickupMediaLocalStorageKey(courseId))
    }
  } catch {
    // Local cleanup must not prevent a course from reaching its final status.
  }

  const bucketName = import.meta.env.VITE_SUPABASE_COURSE_MEDIA_BUCKET?.trim()
  if (!bucketName) return

  try {
    const bucket = getSupabaseClient().storage.from(bucketName)
    const { data: owners, error: ownersError } = await bucket.list(`pickup-notes/${courseId}`, {
      limit: 1000,
    })
    if (ownersError || !owners) return

    for (const owner of owners) {
      if (owner.id !== null || !owner.name) continue
      const ownerPath = `pickup-notes/${courseId}/${owner.name}`
      const { data: files, error: filesError } = await bucket.list(ownerPath, { limit: 1000 })
      if (filesError || !files) continue

      const paths = files
        .filter((file) => file.id !== null && file.name)
        .map((file) => `${ownerPath}/${file.name}`)
      for (let index = 0; index < paths.length; index += 100) {
        await bucket.remove(paths.slice(index, index + 100))
      }
    }
  } catch {
    // Storage cleanup is best effort and must never block course completion.
  }
}

function getAuthEmail(phone: string): string {
  if (!/^\+223\d{8}$/.test(phone)) {
    throw new Error('Saisissez un numéro malien valide.')
  }
  return `${phone.replace(/\D/g, '')}@telimani.local`
}

function getSignInEmail(identifier: string): string {
  const trimmedIdentifier = identifier.trim()
  if (trimmedIdentifier.includes('@')) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedIdentifier)) {
      throw new Error('Saisissez une adresse email valide.')
    }
    return trimmedIdentifier.toLowerCase()
  }

  const normalizedPhone = trimmedIdentifier.replace(/[\s().-]/g, '')
  if (/^\d{8}$/.test(normalizedPhone)) {
    return getAuthEmail(`+223${normalizedPhone}`)
  }
  if (/^00223\d{8}$/.test(normalizedPhone)) {
    return getAuthEmail(`+${normalizedPhone.slice(2)}`)
  }
  if (/^223\d{8}$/.test(normalizedPhone)) {
    return getAuthEmail(`+${normalizedPhone}`)
  }
  if (/^\+223\d{8}$/.test(normalizedPhone)) {
    return getAuthEmail(normalizedPhone)
  }
  throw new Error('Saisissez une adresse email ou un numéro malien valide.')
}

export async function registerProfile(profile: UserProfile, password: string): Promise<ProfileRecord> {
  if (password.length < 8) {
    throw new Error('Le mot de passe doit contenir au moins 8 caractères.')
  }
  const email = getAuthEmail(profile.phone)
  const client = getSupabaseClient()
  const { data: sessionData, error: sessionError } = await client.auth.getSession()
  if (sessionError) {
    throw new Error(`La récupération de la session Supabase a échoué : ${sessionError.message}`)
  }

  let user = sessionData.session?.user
  if (user?.is_anonymous) {
    const { data, error } = await client.auth.updateUser({
      email,
      password,
    })
    if (error) {
      throw new Error(`La sécurisation du compte a échoué : ${error.message}`)
    }
    if (!data.user || data.user.email !== email) {
      throw new Error('Supabase n’a pas confirmé l’identifiant email interne du compte.')
    }
    user = data.user
  } else if (!user) {
    const { data, error } = await client.auth.signUp({
      email,
      password,
    })
    if (error) {
      throw new Error(`La création du compte a échoué : ${error.message}`)
    }
    if (!data.user || !data.session) {
      throw new Error('Le compte a été créé sans session active. Désactivez la confirmation email dans Supabase Auth pour utiliser la connexion sans email de confirmation.')
    }
    user = data.user
  } else if (user.email !== email) {
    throw new Error('La session Supabase active appartient à un autre compte.')
  }

  const deviceId = getOrCreateDeviceId()
  const profileRole = normalizeProfileRole(profile.role)
  const { error } = await client.from('profiles').upsert({
    id: user.id,
    full_name: `${profile.firstName} ${profile.lastName}`,
    phone_number: profile.phone,
    role: profileRole,
    est_client: profile.est_client ?? profile.role === 'client',
    est_conducteur: profile.est_conducteur ?? profile.role === 'driver',
    vehicle_type: profile.vehicleType,
    device_id: deviceId,
  }, { onConflict: 'id', ignoreDuplicates: true })

  if (error) {
    if (error.code === '23505') {
      throw new Error(
        'Ce numéro est déjà associé à un compte. La récupération de ce profil nécessite son ancienne session.',
      )
    }
    throw new Error(`L’inscription du profil a échoué : ${error.message}`)
  }

  const registeredProfile = await readProfileById(client, user.id)
  if (!registeredProfile) {
    throw new Error('Supabase n’a renvoyé aucun profil après son enregistrement.')
  }
  return registeredProfile
}

export async function signInProfileSession(identifier: string, password: string): Promise<ProfileRecord> {
  if (!password) {
    throw new Error('Saisissez votre email ou numéro de téléphone et votre mot de passe.')
  }
  const email = getSignInEmail(identifier)
  const client = getSupabaseClient()
  const { data, error } = await client.auth.signInWithPassword({ email, password })
  if (error) {
    throw new Error(`La connexion a échoué : ${error.message}`)
  }
  if (!data.user) {
    throw new Error('Supabase n’a pas fourni l’identité du compte connecté.')
  }

  const profile = await readProfileById(client, data.user.id)
  if (!profile) {
    throw new Error('Aucun profil Télimani n’est associé à ce compte. Utilisez « Créer un compte » ou contactez le support.')
  }
  return profile
}

export async function getProfileSessionStatus(profileId: string): Promise<{
  authenticated: boolean
  requiresPasswordSetup: boolean
}> {
  const { data, error } = await getSupabaseClient().auth.getUser()
  if (error) {
    throw new Error(`La vérification de votre session a échoué : ${error.message}`)
  }
  const isCurrentUser = data.user?.id === profileId
  return {
    authenticated: isCurrentUser,
    requiresPasswordSetup: isCurrentUser && Boolean(data.user?.is_anonymous),
  }
}

export async function linkProfilePassword(profile: UserProfile, password: string): Promise<void> {
  if (!profile.id) {
    throw new Error('Identifiant de profil manquant. Rechargez votre profil avant de sécuriser le compte.')
  }
  if (password.length < 8) {
    throw new Error('Le mot de passe doit contenir au moins 8 caractères.')
  }
  const email = getAuthEmail(profile.phone)
  const { data, error } = await getSupabaseClient().auth.updateUser({
    email,
    password,
  })
  if (error) {
    throw new Error(`La sécurisation du compte a échoué : ${error.message}`)
  }
  if (!data.user || data.user.id !== profile.id || data.user.email !== email || data.user.is_anonymous) {
    throw new Error('L’identifiant email interne n’a pas été lié au compte. Vérifiez la configuration de confirmation email de Supabase Auth.')
  }
}

export async function signOutProfileSession(): Promise<void> {
  const { error } = await getSupabaseClient().auth.signOut()
  if (error) {
    throw new Error(`La déconnexion Supabase a échoué : ${error.message}`)
  }
}

export async function findUserProfile(profileId: string): Promise<ProfileRecord | null> {
  return readProfileById(getSupabaseClient(), profileId)
}

export async function applyReferralCode(code: string): Promise<void> {
  const normalizedCode = code.trim()
  if (!normalizedCode) {
    throw new Error('Saisissez un code de parrainage.')
  }

  const { data, error } = await getSupabaseClient().rpc('apply_referral_code', {
    p_code: normalizedCode,
  })
  if (error) {
    throw new Error(`La validation du code de parrainage a échoué : ${error.message}`)
  }
  if (data === false || (
    typeof data === 'object' &&
    data !== null &&
    'success' in data &&
    data.success === false
  )) {
    const message = typeof data === 'object' && data !== null && 'message' in data &&
      typeof data.message === 'string'
      ? data.message
      : 'Ce code n’a pas pu être appliqué.'
    throw new Error(message)
  }
}

export async function getReferralCounts(parrainId: string): Promise<ReferralCounts> {
  const client = getSupabaseClient()
  const [rewardsResult, profileResult] = await Promise.all([
    client
      .from('parrainage_recompenses')
      .select('type_filleul')
      .eq('parrain_id', parrainId),
    client
      .from('profiles')
      .select('referral_bonus_days, subscription_expires_at')
      .eq('id', parrainId)
      .maybeSingle(),
  ])
  if (rewardsResult.error) {
    throw new Error(`Le chargement des récompenses de parrainage a échoué : ${rewardsResult.error.message}`)
  }
  if (profileResult.error) {
    throw new Error(`Le chargement du total de jours de parrainage a échoué : ${profileResult.error.message}`)
  }
  if (!Array.isArray(rewardsResult.data)) {
    throw new Error('Supabase a renvoyé une liste de récompenses invalide.')
  }
  const rawBonusDays = profileResult.data?.referral_bonus_days
  const bonusDays = rawBonusDays === null ? 0 : rawBonusDays
  if (typeof bonusDays !== 'number' || !Number.isInteger(bonusDays) || bonusDays < 0) {
    throw new Error('Supabase a renvoyé un total de jours de parrainage invalide.')
  }
  const rawExpiry = profileResult.data?.subscription_expires_at ?? null
  if (rawExpiry !== null && typeof rawExpiry !== 'string') {
    throw new Error('Supabase a renvoyé une expiration d’abonnement invalide.')
  }

  return rewardsResult.data.reduce<ReferralCounts>((counts, row) => {
    if (row.type_filleul === 'client') counts.clients += 1
    else if (row.type_filleul === 'conducteur') counts.conducteurs += 1
    else throw new Error('Supabase a renvoyé un type de filleul invalide.')
    return counts
  }, { clients: 0, conducteurs: 0, bonusDays, subscriptionExpiresAt: rawExpiry })
}

export async function enableUserMode(mode: 'client' | 'conducteur'): Promise<void> {
  const { error } = await getSupabaseClient().rpc('enable_user_mode', {
    p_mode: mode,
  })
  if (error) {
    const workspaceName = mode === 'conducteur' ? 'conducteur' : 'client'
    throw new Error(`L’activation de l’espace ${workspaceName} a échoué : ${error.message}`)
  }
}

export async function listAdminProfiles(): Promise<AdminProfileRecord[]> {
  const { data, error } = await getSupabaseClient().rpc('admin_list_profiles')
  if (error) {
    throw new Error(`Le chargement des profils a échoué : ${error.message}`)
  }
  if (!Array.isArray(data)) {
    throw new Error('Supabase a renvoyé une liste de profils invalide.')
  }
  return data.map(mapAdminProfileRecord)
}

export async function updateAdminProfileRole(
  profileId: string,
  role: UserRole,
  vehicleType: VehicleType | null,
): Promise<void> {
  const { error } = await getSupabaseClient().rpc('admin_update_profile_role', {
    p_profile_id: profileId,
    p_role: role,
    p_vehicle_type: vehicleType,
  })
  if (error) {
    throw new Error(`La modification du rôle a échoué : ${error.message}`)
  }
}

export async function addAdminDriverSubscriptionDays(userId: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('admin_extend_subscription_30_days', {
    p_user_id: userId,
  })
  if (error) {
    throw new Error(`L’ajout de 30 jours d’abonnement a échoué : ${error.message}`)
  }
}

export async function resetAdminUserPassword(profileId: string): Promise<AdminPasswordReset> {
  const { data, error } = await getSupabaseClient().functions.invoke('admin-reset-password', {
    body: { profile_id: profileId },
  })
  if (error) {
    throw new Error(`La réinitialisation du mot de passe a échoué : ${error.message}`)
  }
  if (
    typeof data !== 'object' ||
    data === null ||
    !('success' in data) ||
    data.success !== true ||
    !('full_name' in data) ||
    typeof data.full_name !== 'string' ||
    !('phone_number' in data) ||
    typeof data.phone_number !== 'string' ||
    !('temporary_password' in data) ||
    typeof data.temporary_password !== 'string' ||
    !data.temporary_password
  ) {
    const message = typeof data === 'object' && data !== null &&
      'error' in data && typeof data.error === 'string'
      ? data.error
      : 'La fonction de réinitialisation a renvoyé une réponse invalide.'
    throw new Error(message)
  }

  return {
    fullName: data.full_name,
    phone: data.phone_number,
    temporaryPassword: data.temporary_password,
  }
}

async function readProfileById(
  client: SupabaseClient,
  profileId: string,
): Promise<ProfileRecord | null> {
  const { data, error } = await client
    .from('profiles')
    .select('id, role, est_client, est_conducteur, vehicle_type, full_name, phone_number, subscription_status, subscription_expires_at, last_payment_provider, referral_code, referred_by, referral_bonus_days')
    .eq('id', profileId)
    .maybeSingle()

  if (error) {
    throw new Error(`La récupération du profil a échoué : ${error.message}`)
  }

  if (!data) return null
  return mapProfileRecord(data, 'récupéré')
}

function mapProfileRecord(data: {
  id: unknown
  role: unknown
  est_client?: unknown
  est_conducteur?: unknown
  vehicle_type: unknown
  full_name: unknown
  phone_number: unknown
  subscription_status: unknown
  subscription_expires_at: unknown
  last_payment_provider: unknown
  referral_code: unknown
  referred_by: unknown
  referral_bonus_days: unknown
}, description: 'créé' | 'récupéré'): ProfileRecord {
  if (typeof data.id !== 'string' || !data.id) {
    throw new Error(`Supabase n’a pas renvoyé l’identifiant du profil ${description}.`)
  }
  if (typeof data.full_name !== 'string' || typeof data.phone_number !== 'string') {
    throw new Error(`Supabase n’a pas renvoyé les coordonnées du profil ${description}.`)
  }
  if (
    data.subscription_status !== undefined &&
    data.subscription_status !== null &&
    data.subscription_status !== 'active' &&
    data.subscription_status !== 'inactive' &&
    data.subscription_status !== 'expired'
  ) {
    throw new Error('Supabase a renvoyé un statut d’abonnement invalide.')
  }
  if (
    data.subscription_expires_at !== undefined &&
    data.subscription_expires_at !== null &&
    typeof data.subscription_expires_at !== 'string'
  ) {
    throw new Error('Supabase a renvoyé une date d’expiration invalide.')
  }
  if (
    data.last_payment_provider !== undefined &&
    data.last_payment_provider !== null &&
    data.last_payment_provider !== 'orange_money' &&
    data.last_payment_provider !== 'wave'
  ) {
    throw new Error('Supabase a renvoyé un fournisseur de paiement invalide.')
  }
  if (data.referral_code !== null && typeof data.referral_code !== 'string') {
    throw new Error('Supabase a renvoyé un code de parrainage invalide.')
  }
  if (data.referred_by !== null && typeof data.referred_by !== 'string') {
    throw new Error('Supabase a renvoyé un parrain invalide.')
  }
  if (
    data.referral_bonus_days !== null &&
    data.referral_bonus_days !== undefined &&
    (
      typeof data.referral_bonus_days !== 'number' ||
      !Number.isInteger(data.referral_bonus_days) ||
      data.referral_bonus_days < 0
    )
  ) {
    throw new Error('Supabase a renvoyé un total de jours de parrainage invalide.')
  }

  const [firstName = '', ...lastNameParts] = data.full_name.trim().split(/\s+/)
  const role = normalizeProfileRole(data.role)
  if (
    (data.est_client !== undefined && typeof data.est_client !== 'boolean') ||
    (data.est_conducteur !== undefined && typeof data.est_conducteur !== 'boolean')
  ) {
    throw new Error('Supabase a renvoyé des espaces de profil invalides.')
  }
  const subscriptionStatus = data.subscription_status === 'active' ||
    data.subscription_status === 'inactive' ||
    data.subscription_status === 'expired'
    ? data.subscription_status
    : undefined
  const subscriptionExpiry = typeof data.subscription_expires_at === 'string'
    ? data.subscription_expires_at
    : null
  const lastPaymentProvider = data.last_payment_provider === 'orange_money' ||
    data.last_payment_provider === 'wave'
    ? data.last_payment_provider
    : data.last_payment_provider === null
      ? null
      : undefined
  return {
    id: data.id,
    role,
    est_client: data.est_client === undefined ? role === 'client' : data.est_client,
    est_conducteur: data.est_conducteur === undefined ? role === 'driver' : data.est_conducteur,
    vehicleType: role === 'driver'
      ? normalizeVehicleType(data.vehicle_type)
      : data.vehicle_type === null
        ? null
        : normalizeVehicleType(data.vehicle_type),
    firstName,
    lastName: lastNameParts.join(' '),
    phone: data.phone_number,
    abonnementExpireLe: subscriptionExpiry,
    subscription_status: subscriptionStatus,
    subscription_expires_at: subscriptionExpiry,
    last_payment_provider: lastPaymentProvider,
    codeParrainage: data.referral_code,
    referral_code: data.referral_code,
    referred_by: data.referred_by,
    referral_bonus_days: typeof data.referral_bonus_days === 'number'
      ? data.referral_bonus_days
      : 0,
  }
}

function normalizeProfileRole(value: unknown): UserProfile['role'] {
  if (value === 'client' || value === 'driver' || value === 'admin') return value
  if (value === 'conducteur') return 'driver'
  throw new Error('Supabase a renvoyé un rôle de profil invalide.')
}

function mapAdminProfileRecord(value: unknown): AdminProfileRecord {
  if (typeof value !== 'object' || value === null) {
    throw new Error('Supabase a renvoyé un profil administrateur invalide.')
  }

  const row = value as Record<string, unknown>
  if (
    typeof row.id !== 'string' ||
    typeof row.full_name !== 'string' ||
    (row.phone_number !== null && typeof row.phone_number !== 'string') ||
    (row.subscription_status !== null &&
      row.subscription_status !== 'active' &&
      row.subscription_status !== 'inactive' &&
      row.subscription_status !== 'expired') ||
    (row.subscription_expires_at !== null && typeof row.subscription_expires_at !== 'string') ||
    (row.last_payment_provider !== null &&
      row.last_payment_provider !== 'orange_money' &&
      row.last_payment_provider !== 'wave')
  ) {
    throw new Error('Supabase a renvoyé des informations de profil invalides.')
  }

  const role = normalizeProfileRole(row.role)
  if (
    (row.est_client !== undefined && typeof row.est_client !== 'boolean') ||
    (row.est_conducteur !== undefined && typeof row.est_conducteur !== 'boolean')
  ) {
    throw new Error('Supabase a renvoyé des espaces de profil invalides.')
  }
  let vehicleType: VehicleType | null = null
  if (row.vehicle_type !== null) {
    vehicleType = normalizeVehicleType(row.vehicle_type)
  }

  return {
    id: row.id,
    fullName: row.full_name,
    role,
    estClient: row.est_client === undefined ? role === 'client' : row.est_client,
    estConducteur: row.est_conducteur === undefined ? role === 'driver' : row.est_conducteur,
    phone: row.phone_number,
    vehicleType,
    subscriptionStatus: row.subscription_status,
    subscriptionExpiresAt: row.subscription_expires_at,
    lastPaymentProvider: row.last_payment_provider,
  }
}

function getOrCreateDeviceId(): string {
  try {
    const storedDeviceId = window.localStorage.getItem(deviceIdStorageKey)
    if (storedDeviceId) return storedDeviceId

    const randomBytes = window.crypto.getRandomValues(new Uint8Array(16))
    randomBytes[6] = (randomBytes[6] & 0x0f) | 0x40
    randomBytes[8] = (randomBytes[8] & 0x3f) | 0x80
    const hex = Array.from(randomBytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
    const deviceId = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
    window.localStorage.setItem(deviceIdStorageKey, deviceId)
    return deviceId
  } catch (error) {
    const detail = error instanceof Error ? ` : ${error.message}` : '.'
    throw new Error(`Impossible de créer ou mémoriser l’identifiant de cet appareil${detail}`)
  }
}

export type CourseRecord = DriverRideRequestData & {
  id: string
  vehicleType: VehicleType
  clientId: string
  driverId: string | null
  status: CourseStatus
  refusedBy: string[]
  batchDriverIds: string[]
  batchNumber: number
  batchExpiresAt: string | null
  pickupLat: number | null
  pickupLng: number | null
  destinationLat: number | null
  destinationLng: number | null
  driverLat: number | null
  driverLng: number | null
  driverLocationUpdatedAt: string | null
  clientLat: number | null
  clientLng: number | null
  clientLocationUpdatedAt: string | null
}

export type CourseOfferRecord = {
  id: string
  courseId: string
  senderId: string
  driverId: string
  senderRole: 'client' | 'conducteur'
  price: number
  message: string | null
  status: 'proposee' | 'acceptee' | 'refusee'
  createdAt: string
}

export type NearbyDriverRecord = {
  driverId: string
  latitude: number
  longitude: number
}

export type NearbyCourseAvailability = {
  availableDriverCount: number
  closestDistanceKm: number | null
}

const courseColumns = 'id, depart, destination, depart_lat, depart_lng, destination_lat, destination_lng, conducteur_lat, conducteur_lng, conducteur_position_updated_at, client_lat, client_lng, client_position_updated_at, prix_propose, client_nom, client_telephone, client_id, conducteur_id, statut, refused_by, vehicle_type, batch_driver_ids, batch_number, batch_expires_at'

function mapCourse(row: {
  id: string
  depart: string
  destination: string
  depart_lat: unknown
  depart_lng: unknown
  destination_lat: unknown
  destination_lng: unknown
  conducteur_lat: unknown
  conducteur_lng: unknown
  conducteur_position_updated_at: unknown
  client_lat: unknown
  client_lng: unknown
  client_position_updated_at: unknown
  prix_propose: number
  client_nom: string
  client_telephone: string
  client_id: string
  conducteur_id: string | null
  statut: CourseStatus
  refused_by: string[] | null
  vehicle_type: unknown
  batch_driver_ids: unknown
  batch_number: unknown
  batch_expires_at: unknown
}): CourseRecord {
  if (
    !Array.isArray(row.batch_driver_ids) ||
    !row.batch_driver_ids.every((driverId) => typeof driverId === 'string') ||
    typeof row.batch_number !== 'number' ||
    !Number.isSafeInteger(row.batch_number) ||
    row.batch_number < 1 ||
    (row.batch_expires_at !== null && normalizeTimestamp(row.batch_expires_at) === null)
  ) {
    throw new Error('Supabase a renvoyé des informations de diffusion par vagues invalides.')
  }

  return {
    id: row.id,
    pickup: row.depart,
    destination: row.destination,
    priceFcfa: row.prix_propose,
    vehicleType: normalizeVehicleType(row.vehicle_type),
    clientName: row.client_nom,
    clientPhone: row.client_telephone,
    clientId: row.client_id,
    driverId: row.conducteur_id,
    status: row.statut,
    refusedBy: row.refused_by ?? [],
    batchDriverIds: row.batch_driver_ids,
    batchNumber: row.batch_number,
    batchExpiresAt: normalizeTimestamp(row.batch_expires_at),
    pickupLat: normalizeCoordinate(row.depart_lat, -90, 90),
    pickupLng: normalizeCoordinate(row.depart_lng, -180, 180),
    destinationLat: normalizeCoordinate(row.destination_lat, -90, 90),
    destinationLng: normalizeCoordinate(row.destination_lng, -180, 180),
    driverLat: normalizeCoordinate(row.conducteur_lat, -90, 90),
    driverLng: normalizeCoordinate(row.conducteur_lng, -180, 180),
    driverLocationUpdatedAt: normalizeTimestamp(row.conducteur_position_updated_at),
    clientLat: normalizeCoordinate(row.client_lat, -90, 90),
    clientLng: normalizeCoordinate(row.client_lng, -180, 180),
    clientLocationUpdatedAt: normalizeTimestamp(row.client_position_updated_at),
  }
}

function mapCourseOffer(value: unknown): CourseOfferRecord {
  if (typeof value !== 'object' || value === null) {
    throw new Error('Supabase a renvoyé une offre de course invalide.')
  }
  const row = value as Record<string, unknown>
  if (
    typeof row.id !== 'string' ||
    typeof row.course_id !== 'string' ||
    typeof row.sender_id !== 'string' ||
    typeof row.conducteur_id !== 'string' ||
    (row.sender_role !== 'client' && row.sender_role !== 'conducteur') ||
    typeof row.prix !== 'number' ||
    !Number.isSafeInteger(row.prix) ||
    row.prix <= 0 ||
    (row.message !== null && typeof row.message !== 'string') ||
    (row.statut !== 'proposee' && row.statut !== 'acceptee' && row.statut !== 'refusee') ||
    typeof row.created_at !== 'string' ||
    Number.isNaN(Date.parse(row.created_at))
  ) {
    throw new Error('Supabase a renvoyé des informations d’offre invalides.')
  }

  return {
    id: row.id,
    courseId: row.course_id,
    senderId: row.sender_id,
    driverId: row.conducteur_id,
    senderRole: row.sender_role,
    price: row.prix,
    message: row.message,
    status: row.statut,
    createdAt: row.created_at,
  }
}

function normalizeVehicleType(value: unknown): VehicleType {
  if (value === 'moto' || value === 'taxi_voiture') return value
  throw new Error('Supabase a renvoyé un type de véhicule invalide.')
}

function normalizeCoordinate(value: unknown, min: number, max: number): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
    ? value
    : null
}

function normalizeGpsCoordinate(value: unknown, min: number, max: number): number | null {
  return typeof value === 'number' &&
    !Number.isNaN(value) &&
    Number.isFinite(value) &&
    value >= min &&
    value <= max
    ? value
    : null
}

function normalizeTimestamp(value: unknown): string | null {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : null
}

export async function createCourse(profile: UserProfile, route: RideRoute): Promise<CourseRecord> {
  const client = getSupabaseClient()
  const { data: authData, error: authError } = await client.auth.getUser()
  if (authError) {
    throw new Error(`La vérification de la session Supabase a échoué : ${authError.message}`)
  }
  if (!authData.user) {
    throw new Error('Une session connectée est requise pour créer une course.')
  }
  if (!profile.id || profile.id !== authData.user.id) {
    throw new Error('Le profil chargé ne correspond pas à l’utilisateur connecté. Rechargez votre profil avant de commander.')
  }
  const canUseClientWorkspace = profile.est_client ?? profile.role === 'client'
  if (!canUseClientWorkspace && profile.role !== 'admin') {
    throw new Error(`Seul un profil « client » ou « admin » peut commander une course. Rôle actuel : « ${profile.role} ».`)
  }

  const clientName = `${profile.firstName} ${profile.lastName}`.trim()
  if (!clientName) {
    throw new Error('Le nom du client est manquant. Complétez votre profil avant de commander.')
  }

  const pickupPoint = isValidGeoPoint(route.fromCoordinates) ? route.fromCoordinates : null
  const destinationPoint = isValidGeoPoint(route.toCoordinates) ? route.toCoordinates : null
  const insertPayload = {
    depart: route.from,
    depart_lat: pickupPoint?.[0] ?? null,
    depart_lng: pickupPoint?.[1] ?? null,
    destination: route.to,
    vehicle_type: route.vehicleType,
    destination_lat: destinationPoint?.[0] ?? null,
    destination_lng: destinationPoint?.[1] ?? null,
    conducteur_lat: null,
    conducteur_lng: null,
    conducteur_position_updated_at: null,
    client_lat: null,
    client_lng: null,
    client_position_updated_at: null,
    prix_propose: route.priceFcfa,
    client_nom: clientName,
    client_telephone: profile.phone,
    client_id: authData.user.id,
    conducteur_id: null,
    statut: 'en_attente',
    refused_by: [],
  }
  const { data, error } = await client.from('courses').insert(insertPayload).select(courseColumns).single()

  if (error) {
    console.error('Échec de l’INSERT dans courses', {
      errorCode: error.code,
      errorMessage: error.message,
    })
    const isRlsViolation = error.code === '42501' && /row.level security/i.test(error.message)
    const isAllowedClientRole = canUseClientWorkspace || profile.role === 'admin'
    throw new Error([
      isRlsViolation
        ? 'Supabase a refusé l’insertion dans courses à cause de la règle de sécurité RLS.'
        : `La création de la course a échoué : ${error.message}`,
      ...(isRlsViolation
        ? [
            isAllowedClientRole
              ? `Le rôle du profil (« ${profile.role} ») est autorisé par la règle.`
              : `Cause précise : le rôle du profil est « ${profile.role} », alors que la règle autorise uniquement « client » ou « admin ».`,
            'Le payload respecte les autres conditions locales : client_id = utilisateur connecté, conducteur_id = null, statut = en_attente, client_lat/client_lng = null, autres coordonnées GPS = null et refused_by vide.',
            'La règle RLS ne bloque pas une insertion parce qu’une autre course est déjà en_attente. Le formulaire est masqué uniquement lorsqu’une course est déjà chargée/restaurée dans l’application.',
            ...(isAllowedClientRole
              ? ['Le code PostgreSQL ne précise pas quel prédicat RLS a échoué. Vérifiez que les politiques et les privilèges déployés dans Supabase correspondent à supabase/courses_rls_realtime.sql.']
              : []),
          ]
        : []),
      `Code : ${error.code}`,
      `Message Supabase : ${error.message}`,
      `Détails : ${error.details || 'aucun'}`,
      `Indice : ${error.hint || 'aucun'}`,
    ].join('\n'))
  }

  return mapCourse(data)
}

function isValidGeoPoint(point: [number, number] | null | undefined): point is [number, number] {
  return Boolean(
    point &&
    Number.isFinite(point[0]) &&
    Number.isFinite(point[1]) &&
    point[0] >= -90 &&
    point[0] <= 90 &&
    point[1] >= -180 &&
    point[1] <= 180,
  )
}

function isValidGpsCoordinates(latitude: number, longitude: number): boolean {
  return Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180
}

export async function updateDriverCourseLocation(
  courseId: string,
  latitude: number,
  longitude: number,
): Promise<void> {
  if (!isValidGpsCoordinates(latitude, longitude)) {
    throw new Error('La position GPS du conducteur est invalide.')
  }

  const { error } = await getSupabaseClient().rpc('update_driver_course_location', {
    p_course_id: courseId,
    p_latitude: latitude,
    p_longitude: longitude,
  })

  if (error) {
    throw new Error(`L’envoi de la position du conducteur a échoué : ${error.message}`)
  }
}

export async function updateDriverPresence(
  latitude: number,
  longitude: number,
  vehicleType: VehicleType,
): Promise<void> {
  if (!isValidGpsCoordinates(latitude, longitude)) {
    throw new Error('La position GPS du conducteur est invalide.')
  }

  const { error } = await getSupabaseClient().rpc('update_driver_presence', {
    p_latitude: latitude,
    p_longitude: longitude,
    p_vehicle_type: vehicleType,
  })

  if (error) {
    throw new Error(`La mise à jour de votre disponibilité GPS a échoué : ${error.message}`)
  }
}

export async function getNearbyDrivers(
  latitude: number,
  longitude: number,
  maxDistanceKm: number,
  vehicleType: VehicleType,
): Promise<NearbyDriverRecord[]> {
  if (!isValidGpsCoordinates(latitude, longitude)) {
    throw new Error('Votre position GPS est invalide.')
  }

  const { data, error } = await getSupabaseClient().rpc('get_nearby_drivers', {
    p_latitude: latitude,
    p_longitude: longitude,
    p_max_distance_km: maxDistanceKm,
    p_vehicle_type: vehicleType,
  })

  if (error) {
    throw new Error(`La recherche des conducteurs proches a échoué : ${error.message}`)
  }
  if (data === null) return []
  if (!Array.isArray(data)) {
    throw new Error('Supabase a renvoyé une liste de conducteurs proches invalide.')
  }

  return data.map((row: unknown) => {
    if (typeof row !== 'object' || row === null) {
      throw new Error('Supabase a renvoyé une position de conducteur invalide.')
    }

    const driverId = 'driver_id' in row ? row.driver_id : 'conducteur_id' in row ? row.conducteur_id : 'driverId' in row ? row.driverId : null
    const rawLatitude = 'latitude' in row ? row.latitude : 'conducteur_lat' in row ? row.conducteur_lat : 'lat' in row ? row.lat : null
    const rawLongitude = 'longitude' in row ? row.longitude : 'conducteur_lng' in row ? row.conducteur_lng : 'lng' in row ? row.lng : null
    const driverLatitude = normalizeGpsCoordinate(rawLatitude, -90, 90)
    const driverLongitude = normalizeGpsCoordinate(rawLongitude, -180, 180)
    if (typeof driverId !== 'string' || driverLatitude === null || driverLongitude === null) {
      throw new Error('Supabase a renvoyé des coordonnées de conducteur invalides.')
    }

    return {
      driverId,
      latitude: driverLatitude,
      longitude: driverLongitude,
    }
  })
}

export async function getNearbyCourseAvailability(courseId: string): Promise<NearbyCourseAvailability> {
  const { data, error } = await getSupabaseClient().rpc('get_nearby_available_driver_count_for_course', {
    p_course_id: courseId,
  })

  if (error) {
    throw new Error(`La vérification des conducteurs disponibles à proximité a échoué : ${error.message}`)
  }
  if (
    typeof data !== 'object' ||
    data === null ||
    !('available_driver_count' in data) ||
    !('closest_distance_km' in data)
  ) {
    throw new Error('Supabase a renvoyé des informations de proximité invalides.')
  }

  const availableDriverCount = data.available_driver_count
  const closestDistanceKm = data.closest_distance_km
  if (
    typeof availableDriverCount !== 'number' ||
    !Number.isSafeInteger(availableDriverCount) ||
    availableDriverCount < 0 ||
    (closestDistanceKm !== null &&
      (typeof closestDistanceKm !== 'number' || !Number.isFinite(closestDistanceKm) || closestDistanceKm < 0))
  ) {
    throw new Error('Supabase a renvoyé des informations de proximité invalides.')
  }

  return { availableDriverCount, closestDistanceKm }
}

export async function getCourseDriverPresence(courseId: string): Promise<[number, number] | null> {
  const { data, error } = await getSupabaseClient().rpc('get_course_driver_presence', {
    p_course_id: courseId,
  })

  if (error) {
    throw new Error(`La récupération de la position GPS du conducteur a échoué : ${error.message}`)
  }
  if (data === null) return null
  if (!Array.isArray(data)) {
    throw new Error('Supabase a renvoyé une position GPS du conducteur invalide.')
  }
  if (data.length === 0) return null

  const row: unknown = data[0]
  if (typeof row !== 'object' || row === null || !('latitude' in row) || !('longitude' in row)) {
    throw new Error('Supabase a renvoyé une position GPS du conducteur invalide.')
  }

  const latitude = normalizeGpsCoordinate(row.latitude, -90, 90)
  const longitude = normalizeGpsCoordinate(row.longitude, -180, 180)
  if (latitude === null || longitude === null) return null
  return [latitude, longitude]
}

export async function updateClientCourseLocation(
  courseId: string,
  latitude: number,
  longitude: number,
): Promise<void> {
  if (!isValidGpsCoordinates(latitude, longitude)) {
    throw new Error('Votre position GPS est invalide.')
  }

  const { error } = await getSupabaseClient().rpc('update_client_course_location', {
    p_course_id: courseId,
    p_latitude: latitude,
    p_longitude: longitude,
  })

  if (error) {
    throw new Error(`L’envoi de votre position a échoué : ${error.message}`)
  }
}

export async function getDriverCourses(driverId: string, vehicleType: VehicleType): Promise<CourseRecord[]> {
  const { data, error } = await getSupabaseClient()
    .from('courses')
    .select(courseColumns)
    .or(`statut.eq.en_attente,and(conducteur_id.eq.${driverId},statut.in.(acceptee,en_cours,terminee))`)
    .not('refused_by', 'cs', `{${driverId}}`)

  if (error) {
    throw new Error(`Le chargement des courses a échoué : ${error.message}`)
  }

  return data
    .map(mapCourse)
    .filter((course) => course.status !== 'en_attente' || (
      course.vehicleType === vehicleType &&
      course.batchDriverIds.includes(driverId)
    ))
}

export async function getDriverCourse(courseId: string, driverId: string): Promise<CourseRecord | null> {
  const { data, error } = await getSupabaseClient()
    .from('courses')
    .select(courseColumns)
    .eq('id', courseId)
    .eq('conducteur_id', driverId)
    .maybeSingle()

  if (error) {
    throw new Error(`La mise à jour de la course active a échoué : ${error.message}`)
  }

  return data ? mapCourse(data) : null
}

export async function declineCourse(courseId: string): Promise<CourseRecord> {
  const { data, error } = await getSupabaseClient()
    .rpc('refuse_course', { p_course_id: courseId })

  if (error) {
    throw new Error(`Le refus de la course a échoué : ${error.message}`)
  }
  if (!data) {
    throw new Error('Supabase n’a pas renvoyé la course après son refus.')
  }

  return mapCourse(data)
}

export async function expirePendingCourse(courseId: string): Promise<CourseRecord> {
  const { data, error } = await getSupabaseClient()
    .rpc('expire_course_if_pending', { p_course_id: courseId })

  if (error) {
    throw new Error(`L’expiration de la demande a échoué : ${error.message}`)
  }
  if (!data) {
    throw new Error('Supabase n’a pas renvoyé la course après son expiration.')
  }

  return mapCourse(data)
}

export async function transitionCourse(
  courseId: string,
  currentStatus: CourseStatus,
  nextStatus: CourseStatus,
  driverId?: string,
): Promise<CourseRecord> {
  const updates: { statut: CourseStatus; conducteur_id?: string } = { statut: nextStatus }
  if (nextStatus === 'acceptee') {
    if (!driverId) throw new Error('Identifiant du conducteur manquant.')
    const { data: driverProfile, error: profileError } = await getSupabaseClient()
      .from('profiles')
      .select('role, est_conducteur, subscription_status, subscription_expires_at, vehicle_type')
      .eq('id', driverId)
      .maybeSingle()
    if (profileError) {
      throw new Error(`La vérification de l’abonnement a échoué : ${profileError.message}`)
    }
    if (!driverProfile) {
      throw new Error('Profil conducteur introuvable.')
    }
    if (
      driverProfile.role !== 'admin' &&
      !(driverProfile.est_conducteur ?? driverProfile.role === 'driver')
    ) {
      throw new Error('L’espace conducteur n’est pas activé sur ce compte.')
    }
    if (driverProfile.role !== 'admin') {
      if (driverProfile.vehicle_type !== null && driverProfile.vehicle_type !== 'moto' && driverProfile.vehicle_type !== 'taxi_voiture') {
        throw new Error('Le type de véhicule du profil conducteur est invalide.')
      }
      const { data: course, error: courseError } = await getSupabaseClient()
        .from('courses')
        .select('vehicle_type')
        .eq('id', courseId)
        .maybeSingle()
      if (courseError) {
        throw new Error(`La vérification du véhicule de la course a échoué : ${courseError.message}`)
      }
      if (!course || course.vehicle_type !== driverProfile.vehicle_type) {
        throw new Error('Cette course ne correspond pas au véhicule enregistré sur votre profil.')
      }
      const subscriptionExpiry = driverProfile.subscription_expires_at
        ? new Date(driverProfile.subscription_expires_at).getTime()
        : Number.NaN
      if (
        driverProfile.subscription_status !== 'active' ||
        subscriptionExpiry <= Date.now()
      ) {
        throw new Error('Un abonnement conducteur actif est requis pour accepter cette course.')
      }
    }
    updates.conducteur_id = driverId
  }

  let query = getSupabaseClient()
    .from('courses')
    .update(updates)
    .eq('id', courseId)
    .eq('statut', currentStatus)

  if (nextStatus === 'acceptee') {
    query = query.is('conducteur_id', null)
  } else if (driverId) {
    query = query.eq('conducteur_id', driverId)
  }

  const { data, error } = await query
    .select(courseColumns)
    .maybeSingle()

  if (error) {
    throw new Error(`La mise à jour de la course a échoué : ${error.message}`)
  }

  if (!data) {
    throw new Error('Le statut de cette course a changé. Actualisez la liste avant de réessayer.')
  }

  const course = mapCourse(data)
  if (course.status === 'terminee' || course.status === 'annulee') {
    void removeCoursePickupMedia(course.id)
  }
  return course
}

export async function cancelClientCourse(courseId: string, clientId: string): Promise<CourseRecord> {
  const { data, error } = await getSupabaseClient()
    .from('courses')
    .update({ statut: 'annulee' })
    .eq('id', courseId)
    .eq('client_id', clientId)
    .eq('statut', 'en_attente')
    .select(courseColumns)
    .maybeSingle()

  if (error) {
    throw new Error(`L’annulation de la course a échoué : ${error.message}`)
  }

  if (!data) {
    throw new Error('Cette course ne peut plus être annulée car son statut a changé.')
  }

  const course = mapCourse(data)
  void removeCoursePickupMedia(course.id)
  return course
}

export async function getClientCourse(courseId: string, clientId: string): Promise<CourseRecord | null> {
  const { data, error } = await getSupabaseClient()
    .from('courses')
    .select(courseColumns)
    .eq('id', courseId)
    .eq('client_id', clientId)
    .maybeSingle()

  if (error) {
    throw new Error(`Le chargement de votre course a échoué : ${error.message}`)
  }

  return data ? mapCourse(data) : null
}

export async function getClientCourseHistory(clientId: string): Promise<CourseRecord[]> {
  const { data, error } = await getSupabaseClient()
    .from('courses')
    .select(courseColumns)
    .eq('client_id', clientId)
    .limit(50)

  if (error) {
    throw new Error(`Le chargement de l’historique des courses a échoué : ${error.message}`)
  }
  if (!Array.isArray(data)) {
    throw new Error('Supabase a renvoyé un historique de courses invalide.')
  }
  return data.map(mapCourse).filter((course) => course.status !== 'en_attente')
}

export async function getCourseOffers(courseId: string): Promise<CourseOfferRecord[]> {
  const { data, error } = await getSupabaseClient()
    .from('course_offres')
    .select('id, course_id, sender_id, conducteur_id, sender_role, prix, message, statut, created_at')
    .eq('course_id', courseId)
    .order('created_at', { ascending: true })

  if (error) {
    throw new Error(`Le chargement de la négociation a échoué : ${error.message}`)
  }
  if (!Array.isArray(data)) {
    throw new Error('Supabase a renvoyé un fil de négociation invalide.')
  }
  return data.map(mapCourseOffer)
}

export async function sendCourseOffer(
  courseId: string,
  driverId: string,
  price: number,
  message: string,
): Promise<CourseOfferRecord> {
  if (!Number.isSafeInteger(price) || price <= 0) {
    throw new Error('Saisissez un montant entier supérieur à zéro.')
  }

  const { data, error } = await getSupabaseClient().rpc('proposer_offre_course', {
    p_course_id: courseId,
    p_conducteur_id: driverId,
    p_prix: price,
    p_message: message.trim() || null,
  })
  if (error) {
    throw new Error(`L’envoi de la contre-offre a échoué : ${error.message}`)
  }
  if (!data) {
    throw new Error('Supabase n’a pas confirmé l’envoi de la contre-offre.')
  }
  return mapCourseOffer(data)
}

export async function acceptCourseOffer(offerId: string): Promise<CourseRecord> {
  const { data, error } = await getSupabaseClient().rpc('accepter_offre_course', {
    p_offre_id: offerId,
  })
  if (error) {
    throw new Error(`L’acceptation de l’offre a échoué : ${error.message}`)
  }
  if (!data) {
    throw new Error('Supabase n’a pas renvoyé la course après l’acceptation de l’offre.')
  }
  return mapCourse(data)
}

export async function refuseCourseOffer(offerId: string): Promise<CourseOfferRecord> {
  const { data, error } = await getSupabaseClient().rpc('refuser_offre_course', {
    p_offre_id: offerId,
  })
  if (error) {
    throw new Error(`Le refus de l’offre a échoué : ${error.message}`)
  }
  if (!data) {
    throw new Error('Supabase n’a pas confirmé le refus de l’offre.')
  }
  return mapCourseOffer(data)
}

export async function advanceCourseBatch(courseId: string): Promise<CourseRecord> {
  const { data, error } = await getSupabaseClient().rpc('advance_course_batch', {
    p_course_id: courseId,
  })
  if (error) {
    throw new Error(`Le passage à la vague suivante a échoué : ${error.message}`)
  }
  if (!data) {
    throw new Error('Supabase n’a pas renvoyé la course après la mise à jour de la vague.')
  }
  return mapCourse(data)
}

export type CourseDriverContact = {
  name: string
  phone: string
}

export async function getCourseDriverContact(courseId: string): Promise<CourseDriverContact | null> {
  const { data, error } = await getSupabaseClient()
    .rpc('get_course_driver_contact', { p_course_id: courseId })

  if (error) {
    throw new Error(`La récupération des coordonnées du conducteur a échoué : ${error.message}`)
  }
  if (!data?.length) return null

  const contact: unknown = data[0]
  if (
    typeof contact !== 'object' ||
    contact === null ||
    !('driver_name' in contact) ||
    typeof contact.driver_name !== 'string' ||
    !('driver_phone' in contact) ||
    typeof contact.driver_phone !== 'string'
  ) {
    throw new Error('Supabase a renvoyé des coordonnées de conducteur invalides.')
  }

  return { name: contact.driver_name, phone: contact.driver_phone }
}

export function subscribeToCourseChanges(onChange: () => void, onError: (message: string) => void): () => void {
  return subscribeToCourseFeed('public-courses', undefined, onChange, onError)
}

export function subscribeToCourseOffers(
  courseId: string,
  onChange: () => void,
  onError: (message: string) => void,
): () => void {
  try {
    const client = getSupabaseClient()
    const channel = client
      .channel(`course-offres-${courseId}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'course_offres',
        filter: `course_id=eq.${courseId}`,
      }, onChange)
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'course_offres',
        filter: `course_id=eq.${courseId}`,
      }, onChange)

    channel.subscribe((status, error) => {
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        onError(`L’abonnement temps réel aux offres a échoué${error?.message ? ` : ${error.message}` : '.'}`)
      }
    })

    return () => {
      void client.removeChannel(channel)
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'L’abonnement aux offres a échoué.'
    queueMicrotask(() => onError(message))
    return () => {}
  }
}

export function subscribeToClientCourse(
  courseId: string,
  onChange: () => void,
  onError: (message: string) => void,
): () => void {
  return subscribeToCourseFeed(`client-course-${courseId}`, `id=eq.${courseId}`, onChange, onError, 'UPDATE')
}

export function subscribeToActiveCourse(
  courseId: string,
  onChange: () => void,
  onError: (message: string) => void,
): () => void {
  return subscribeToCourseFeed(`active-course-${courseId}`, `id=eq.${courseId}`, onChange, onError, 'UPDATE')
}

function subscribeToCourseFeed(
  channelName: string,
  filter: string | undefined,
  onChange: () => void,
  onError: (message: string) => void,
  event: '*' | 'UPDATE' = '*',
): () => void {
  try {
    const client = getSupabaseClient()
    let channel = client.channel(channelName)
    channel = filter
      ? channel.on('postgres_changes', { event, schema: 'public', table: 'courses', filter }, onChange)
      : channel.on('postgres_changes', { event, schema: 'public', table: 'courses' }, onChange)
    channel
      .subscribe((status, error) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          onError(`L’abonnement temps réel aux courses a échoué${error?.message ? ` : ${error.message}` : '.'}`)
        }
      })

    return () => {
      void client.removeChannel(channel)
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'L’abonnement aux courses a échoué.'
    queueMicrotask(() => onError(message))
    return () => {}
  }
}
