import { useCallback, useEffect, useRef, useState } from 'react'
import { Volume2 } from 'lucide-react'
import { Header } from './components/Header'
import { MapBackground } from './components/MapBackground'
import { LiveMapTracking } from './components/LiveMapTracking'
import { RideForm } from './components/RideForm'
import { BottomNav } from './components/BottomNav'
import { Onboarding } from './components/Onboarding'
import { ClientRideTracking } from './components/ClientRideTracking'
import { DriverSubscriptionPanel } from './components/DriverSubscriptionPanel'
import { DriverRideRequest, type DriverRideRequestAction } from './components/DriverRideRequest'
import { AdminManagementPage } from './components/AdminManagementPage'
import { AdminViewSwitcher, type AdminView } from './components/AdminViewSwitcher'
import {
  cancelClientCourse,
  createCourse,
  advanceCourseBatch,
  activateDriverSubscription,
  applyReferralCode,
  declineCourse,
  enableUserMode,
  expirePendingCourse,
  findUserProfile,
  getClientCourse,
  getClientCourseHistory,
  getCourseDriverPresence,
  getCourseDriverContact,
  getDriverCourse,
  getDriverCourses,
  getProfileSessionStatus,
  getNearbyDrivers,
  getSubscriptionExpiryDate,
  isDriverSubscriptionActive,
  registerProfile,
  signInProfileSession,
  linkProfilePassword,
  signOutProfileSession,
  subscribeToClientCourse,
  subscribeToActiveCourse,
  subscribeToCourseChanges,
  transitionCourse,
  updateClientCourseLocation,
  updateDriverPresence,
  updateDriverCourseLocation,
  type CourseRecord,
  type NearbyDriverRecord,
} from './lib/supabaseClient'
import type { GeoPoint } from './lib/africanGeocoder'
import { PriceNegotiationChat } from './components/PriceNegotiationChat'
import { ReferralProgramCard } from './components/ReferralProgramCard'
import { NetworkStatusBanner } from './components/NetworkStatusBanner'
import { CourseHistoryPanel, ProfilePanel } from './components/WorkspacePanels'
import { useColorMode } from './hooks/useColorMode'
import { getTransitionForQueuedAction, isNetworkFailure, useOfflineQueue } from './hooks/useOfflineQueue'
import './styles/accessibility-themes.css'
import {
  isAudioUnlocked,
  playNewRideAlert,
  playRideAlertTest,
  stopRideAlert,
  unlockRideAudio,
} from './utils/rideAlert'
import type { CourseStatus, RideRoute, UserProfile, UserRole, VehicleType } from './types'

const profileStorageKey = 'code-telimani-profile'
const referralStorageKey = 'telimani_referral_code'
const clientCourseStorageKey = 'code-telimani-active-course'
const clientCourseDeadlineStorageKey = 'code-telimani-course-deadline'
const arrivedCourseStorageKey = 'code-telimani-arrived-courses'
const clientCourseTimeoutMs = 90_000
const nearbyDriverRadiusKm = 5
const nearbyDriverSearchRadiiKm = [2, 3, nearbyDriverRadiusKm]

type ProfileState = {
  profile: UserProfile | null
  storageError: string | null
}

type StoredUserProfile = Omit<UserProfile, 'role' | 'vehicleType'> & {
  role: UserRole | 'conducteur' | 'Client' | 'Conducteur'
  vehicleType?: VehicleType | null
}

type ClientCourseNotification = {
  key: string
  kind: 'accepted' | 'refused'
  message: string
  driverName?: string
  driverPhone?: string
}

type NearbyDriver = NearbyDriverRecord & {
  distanceKm: number
}

type ClientNearbySearch = {
  radiusKm: number | null
  driverCount: number
  isSearching: boolean
  locationSource: 'pickup' | 'gps' | null
}

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
}

type NavigatorWithStandalone = Navigator & {
  standalone?: boolean
}

function isStoredUserProfile(value: unknown): value is StoredUserProfile {
  if (typeof value !== 'object' || value === null) return false
  return (
    'firstName' in value &&
    typeof value.firstName === 'string' &&
    value.firstName.trim().length > 0 &&
    'lastName' in value &&
    typeof value.lastName === 'string' &&
    value.lastName.trim().length > 0 &&
    'phone' in value &&
    typeof value.phone === 'string' &&
    /^\+223\d{8}$/.test(value.phone) &&
    'role' in value &&
    (value.role === 'client' ||
      value.role === 'driver' ||
      value.role === 'admin' ||
      value.role === 'conducteur' ||
      value.role === 'Client' ||
      value.role === 'Conducteur') &&
    (!('vehicleType' in value) ||
      value.vehicleType === null ||
      value.vehicleType === 'moto' ||
      value.vehicleType === 'taxi_voiture') &&
    (!('abonnementExpireLe' in value) ||
      value.abonnementExpireLe === null ||
      typeof value.abonnementExpireLe === 'string') &&
    (!('subscription_status' in value) ||
      value.subscription_status === undefined ||
      value.subscription_status === 'active' ||
      value.subscription_status === 'inactive' ||
      value.subscription_status === 'expired') &&
    (!('subscription_expires_at' in value) ||
      value.subscription_expires_at === undefined ||
      value.subscription_expires_at === null ||
      typeof value.subscription_expires_at === 'string') &&
    (!('last_payment_provider' in value) ||
      value.last_payment_provider === undefined ||
      value.last_payment_provider === null ||
      value.last_payment_provider === 'orange_money' ||
      value.last_payment_provider === 'wave') &&
    (!('codeParrainage' in value) ||
      value.codeParrainage === null ||
      typeof value.codeParrainage === 'string') &&
    (!('referral_code' in value) ||
      value.referral_code === null ||
      typeof value.referral_code === 'string') &&
    (!('referred_by' in value) ||
      value.referred_by === null ||
      typeof value.referred_by === 'string') &&
    (!('referral_bonus_days' in value) ||
      (typeof value.referral_bonus_days === 'number' &&
        Number.isInteger(value.referral_bonus_days) &&
        value.referral_bonus_days >= 0)) &&
    (!('id' in value) || (typeof value.id === 'string' && value.id.length > 0))
  )
}

function loadProfile(): ProfileState {
  try {
    const savedProfile = window.localStorage.getItem(profileStorageKey)
    if (!savedProfile) return { profile: null, storageError: null }

    const parsedProfile: unknown = JSON.parse(savedProfile)
    if (isStoredUserProfile(parsedProfile) && parsedProfile.id) {
      const profile: UserProfile = {
        ...parsedProfile,
        role: parsedProfile.role === 'client' || parsedProfile.role === 'Client'
          ? 'client'
          : parsedProfile.role === 'admin'
            ? 'admin'
            : 'driver',
        vehicleType: parsedProfile.vehicleType ?? null,
      }
      return { profile, storageError: null }
    }

    return {
      profile: null,
      storageError: isStoredUserProfile(parsedProfile)
        ? 'Ce profil ne possède pas d’identité Supabase active. Les anciens profils nécessitent leur session d’origine.'
        : 'Le profil enregistré est invalide. Veuillez renseigner à nouveau vos informations.',
    }
  } catch {
    return {
      profile: null,
      storageError: 'Impossible de lire le profil enregistré. Veuillez renseigner à nouveau vos informations.',
    }
  }
}

const today = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
}).format(new Date())

function getCoursePoint(latitude: number | null, longitude: number | null): [number, number] | null {
  return latitude === null || longitude === null ? null : [latitude, longitude]
}

function getValidGpsPoint(point: GeoPoint | null): GeoPoint | null {
  return point &&
    Number.isFinite(point[0]) &&
    Number.isFinite(point[1]) &&
    point[0] >= -90 &&
    point[0] <= 90 &&
    point[1] >= -180 &&
    point[1] <= 180
    ? point
    : null
}

function hasClientWorkspace(profile: UserProfile): boolean {
  return profile.est_client ?? profile.role === 'client'
}

function hasDriverWorkspace(profile: UserProfile): boolean {
  return profile.est_conducteur ?? profile.role === 'driver'
}

function getDefaultWorkspace(profile: UserProfile | null): 'client' | 'driver' {
  if (!profile) return 'client'
  if (profile.role === 'driver' && hasDriverWorkspace(profile)) return 'driver'
  if (hasClientWorkspace(profile)) return 'client'
  return 'driver'
}

function getDistanceKm(from: GeoPoint, to: GeoPoint): number {
  const radians = (degrees: number) => degrees * Math.PI / 180
  const [fromLatitude, fromLongitude] = from.map(radians)
  const [toLatitude, toLongitude] = to.map(radians)
  const latitudeDifference = toLatitude - fromLatitude
  const longitudeDifference = toLongitude - fromLongitude
  const haversine =
    Math.sin(latitudeDifference / 2) ** 2 +
    Math.cos(fromLatitude) * Math.cos(toLatitude) * Math.sin(longitudeDifference / 2) ** 2
  return 6371.0088 * 2 * Math.asin(Math.sqrt(Math.min(1, haversine)))
}

function formatDriverDistance(distanceKm: number): string {
  return distanceKm < 0.9995
    ? `À ${Math.round(distanceKm * 1000)} m`
    : `À ${distanceKm.toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`
}

function formatPickupDistance(distanceKm: number): string {
  return distanceKm < 0.9995
    ? `À ${Math.round(distanceKm * 1000)} m de vous`
    : `À ${distanceKm.toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km de vous`
}

function getNearbyDriverPoint(drivers: NearbyDriver[], driverId: string | null): GeoPoint | null {
  const driver = driverId ? drivers.find((nearbyDriver) => nearbyDriver.driverId === driverId) : null
  return driver ? [driver.latitude, driver.longitude] : null
}

function getFreshCoursePoint(
  latitude: number | null,
  longitude: number | null,
  updatedAt: string | null,
): [number, number] | null {
  const updatedTime = updatedAt ? Date.parse(updatedAt) : Number.NaN
  if (!Number.isFinite(updatedTime) || Date.now() - updatedTime > 30_000) return null
  const point = getCoursePoint(latitude, longitude)
  return point &&
    Number.isFinite(point[0]) &&
    Number.isFinite(point[1]) &&
    point[0] >= -90 &&
    point[0] <= 90 &&
    point[1] >= -180 &&
    point[1] <= 180
    ? point
    : null
}

function formatClientPositionStatus(course: CourseRecord): string {
  const point = getValidGpsPoint(getCoursePoint(course.clientLat, course.clientLng))
  if (!point) return 'En attente de la position GPS du client…'

  const coordinates = `${point[0].toFixed(5)}, ${point[1].toFixed(5)}`
  const updatedTime = course.clientLocationUpdatedAt
    ? Date.parse(course.clientLocationUpdatedAt)
    : Number.NaN
  if (!Number.isFinite(updatedTime)) return `Position client reçue · ${coordinates}`

  const updatedAt = new Intl.DateTimeFormat('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(new Date(updatedTime))
  return `Position client reçue · ${coordinates} · mise à jour à ${updatedAt}`
}

function describeGeolocationError(error: GeolocationPositionError): string {
  if (error.code === error.PERMISSION_DENIED) return 'Autorisez l’accès à votre position pour activer le GPS en direct.'
  if (error.code === error.POSITION_UNAVAILABLE) return 'Votre position GPS est momentanément indisponible.'
  if (error.code === error.TIMEOUT) return 'La récupération de votre position GPS a expiré.'
  return error.message || 'Le suivi GPS a échoué.'
}

function watchGpsPosition(
  onPosition: (position: GeolocationPosition) => void,
  onError: (message: string) => void,
): { stop: () => void; refresh: () => void } {
  if (!navigator.geolocation) {
    onError('La géolocalisation n’est pas disponible sur cet appareil.')
    return { stop: () => {}, refresh: () => {} }
  }

  let active = true
  const options: PositionOptions = {
    enableHighAccuracy: true,
    maximumAge: 0,
    timeout: 15_000,
  }
  let lastPositionReceivedAt = 0
  let lastPositionTimestamp = 0
  const publishPosition = (position: GeolocationPosition) => {
    if (!active) return
    if (!getValidGpsPoint([position.coords.latitude, position.coords.longitude])) {
      onError('Le navigateur a renvoyé une position GPS invalide.')
      return
    }
    if (position.timestamp < lastPositionTimestamp) return
    lastPositionTimestamp = position.timestamp
    lastPositionReceivedAt = Date.now()
    onPosition(position)
  }
  const refresh = (reportTimeout: boolean) => {
    if (!active) return
    const requestStartedAt = Date.now()
    try {
      navigator.geolocation.getCurrentPosition((position) => {
        publishPosition(position)
      }, (error) => {
        if (
          active &&
          lastPositionReceivedAt <= requestStartedAt &&
          (reportTimeout || error.code !== error.TIMEOUT)
        ) {
          onError(describeGeolocationError(error))
        }
      }, options)
    } catch (error) {
      if (active) onError(error instanceof Error ? error.message : 'La récupération GPS a échoué.')
    }
  }

  let watchId: number | null = null
  try {
    watchId = navigator.geolocation.watchPosition((position) => {
      publishPosition(position)
    }, (error) => {
      if (
        active &&
        error.code !== error.TIMEOUT &&
        Date.now() - lastPositionReceivedAt >= 15_000
      ) {
        onError(describeGeolocationError(error))
      }
    }, options)
  } catch (error) {
    onError(error instanceof Error ? error.message : 'Le suivi GPS n’a pas pu démarrer.')
  }

  try {
    navigator.geolocation.getCurrentPosition((position) => {
      publishPosition(position)
    }, (error) => {
      if (active && lastPositionReceivedAt === 0 && error.code === error.PERMISSION_DENIED) {
        onError(describeGeolocationError(error))
      }
    }, options)
  } catch (error) {
    if (active) onError(error instanceof Error ? error.message : 'La récupération GPS a échoué.')
  }

  const refreshInterval = window.setInterval(() => refresh(false), 5_000)
  const handleVisibilityChange = () => {
    if (document.visibilityState === 'visible') refresh(false)
  }
  document.addEventListener('visibilitychange', handleVisibilityChange)

  return {
    refresh: () => refresh(true),
    stop: () => {
      active = false
      window.clearInterval(refreshInterval)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      if (watchId !== null) navigator.geolocation.clearWatch(watchId)
    },
  }
}

function App() {
  const [profileState, setProfileState] = useState(loadProfile)
  const [referralMessage, setReferralMessage] = useState<string | null>(null)
  const referralApplyInProgress = useRef(false)
  const [activeWorkspace, setActiveWorkspace] = useState<'client' | 'driver'>(() =>
    getDefaultWorkspace(profileState.profile),
  )
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [isAppInstalled, setIsAppInstalled] = useState(() =>
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as NavigatorWithStandalone).standalone === true,
  )
  const [installError, setInstallError] = useState<string | null>(null)
  const [authenticatedProfileId, setAuthenticatedProfileId] = useState<string | null>(null)
  const [profileDataLoadedId, setProfileDataLoadedId] = useState<string | null>(null)
  const [verifiedAdminProfileId, setVerifiedAdminProfileId] = useState<string | null>(null)
  const [clockNow, setClockNow] = useState(() => Date.now())
  const [accountLinkRequired, setAccountLinkRequired] = useState(false)
  const [adminView, setAdminView] = useState<AdminView>('admin')
  const [adminVehicleType, setAdminVehicleType] = useState<VehicleType>('moto')
  const [activeTab, setActiveTab] = useState('Course')
  const [acceptedDestination, setAcceptedDestination] = useState<string | null>(null)
  const [driverCourses, setDriverCourses] = useState<CourseRecord[]>([])
  const [driverCoursesError, setDriverCoursesError] = useState<string | null>(null)
  const [isLoadingDriverCourses, setIsLoadingDriverCourses] = useState(true)
  const [driverRefreshKey, setDriverRefreshKey] = useState(0)
  const seenPendingRideIds = useRef<Set<string>>(new Set())
  const pendingRideBaselineDriverId = useRef<string | null>(null)
  const hasPendingRideBaseline = useRef(false)
  const [rideAlertAudioUnlocked, setRideAlertAudioUnlocked] = useState(isAudioUnlocked)
  const [isUnlockingRideAudio, setIsUnlockingRideAudio] = useState(false)
  const [driverAlertError, setDriverAlertError] = useState<string | null>(null)
  const [driverOnline, setDriverOnline] = useState(false)
  const previousDriverOnlineProfileId = useRef(profileState.profile?.id ?? null)
  const [dismissedDriverCourseIds, setDismissedDriverCourseIds] = useState<string[]>([])
  const [clientCourse, setClientCourse] = useState<CourseRecord | null>(null)
  const [clientCourseError, setClientCourseError] = useState<string | null>(null)
  const [clientVehicleType, setClientVehicleType] = useState<VehicleType>('moto')
  const [driverGpsActive, setDriverGpsActive] = useState(false)
  const [driverGpsWarning, setDriverGpsWarning] = useState<string | null>(null)
  const [driverPosition, setDriverPosition] = useState<GeoPoint | null>(null)
  const [driverGpsAccuracy, setDriverGpsAccuracy] = useState<number | null>(null)
  const gpsRefresh = useRef<(() => void) | null>(null)
  const [clientGpsActive, setClientGpsActive] = useState(false)
  const [clientGpsWarning, setClientGpsWarning] = useState<string | null>(null)
  const [clientPosition, setClientPosition] = useState<GeoPoint | null>(null)
  const [clientGpsAccuracy, setClientGpsAccuracy] = useState<number | null>(null)
  const [courseDriverPresence, setCourseDriverPresence] = useState<{ courseId: string; position: GeoPoint } | null>(null)
  const [courseDriverPresenceError, setCourseDriverPresenceError] = useState<string | null>(null)
  const [nearbyDrivers, setNearbyDrivers] = useState<NearbyDriver[]>([])
  const [nearbyDriversError, setNearbyDriversError] = useState<string | null>(null)
  const [nearbySearch, setNearbySearch] = useState<ClientNearbySearch>({
    radiusKm: null,
    driverCount: 0,
    isSearching: false,
    locationSource: null,
  })
  const [routePreview, setRoutePreview] = useState<{
    from: string
    to: string
    fromCoordinates: GeoPoint | null
    toCoordinates: GeoPoint | null
  } | null>(null)
  const [isRideSheetCollapsed, setIsRideSheetCollapsed] = useState(false)
  const [clientHistory, setClientHistory] = useState<CourseRecord[]>([])
  const [clientHistoryError, setClientHistoryError] = useState<string | null>(null)
  const [isLoadingClientHistory, setIsLoadingClientHistory] = useState(false)
  const [arrivedCourseIds, setArrivedCourseIds] = useState<string[]>(() => {
    try {
      const saved: unknown = JSON.parse(window.localStorage.getItem(arrivedCourseStorageKey) ?? '[]')
      return Array.isArray(saved) ? saved.filter((courseId): courseId is string => typeof courseId === 'string') : []
    } catch {
      return []
    }
  })
  const [colorMode, setColorMode] = useColorMode()
  const [clientNotification, setClientNotification] = useState<ClientCourseNotification | null>(null)
  const lastObservedCourseStatus = useRef<{ courseId: string; status: CourseStatus; driverId: string | null } | null>(null)
  const lastNotifiedStatus = useRef<{ courseId: string; status: CourseStatus } | null>(null)
  const notificationAudioContext = useRef<AudioContext | null>(null)
  const isVerifiedAdmin = profileState.profile?.role === 'admin' &&
    verifiedAdminProfileId === profileState.profile.id
  const workspaceRole = isVerifiedAdmin
    ? adminView === 'admin' ? undefined : adminView
    : activeWorkspace
  const isClientWorkspace = workspaceRole === 'client'
  const isDriverWorkspace = workspaceRole === 'driver'
  const isAdminDashboard = isVerifiedAdmin && adminView === 'admin'
  const driverVehicleType = isDriverWorkspace
    ? profileState.profile && hasDriverWorkspace(profileState.profile)
      ? profileState.profile.vehicleType
      : adminVehicleType
    : null
  const driverSubscriptionActive = isDriverWorkspace && (
    profileState.profile?.role === 'admin' ||
    (profileState.profile ? isDriverSubscriptionActive(profileState.profile, clockNow) : false)
  )
  const executeQueuedCourseAction = useCallback(async (item: { courseId: string; driverId: string; action: 'accept' | 'start' | 'finish' }) => {
    const { currentStatus, nextStatus } = getTransitionForQueuedAction(item.action)
    if (item.action === 'accept') {
      try {
        return await transitionCourse(item.courseId, currentStatus, nextStatus, item.driverId)
      } catch (error) {
        const latestCourse = await getDriverCourse(item.courseId, item.driverId)
        if (latestCourse?.status === nextStatus && latestCourse.driverId === item.driverId) return latestCourse
        throw error
      }
    }
    const latestCourse = await getDriverCourse(item.courseId, item.driverId)
    if (!latestCourse) throw new Error('La course n’est plus attribuée à ce conducteur.')
    if (
      latestCourse.status === nextStatus &&
      latestCourse.driverId === item.driverId
    ) return latestCourse
    if (latestCourse.status !== currentStatus) {
      throw new Error('Le statut de la course a changé pendant la coupure. Vérifiez la course avant de réessayer.')
    }
    return transitionCourse(item.courseId, currentStatus, nextStatus, item.driverId)
  }, [])
  const applyQueuedCourse = useCallback((course: CourseRecord) => {
    setDriverCourses((currentCourses) => currentCourses.map((currentCourse) =>
      currentCourse.id === course.id ? course : currentCourse,
    ))
    if (course.status === 'acceptee' || course.status === 'en_cours') {
      setAcceptedDestination(course.destination)
    }
  }, [])
  const offlineQueue = useOfflineQueue(
    profileState.profile?.id ?? null,
    executeQueuedCourseAction,
    applyQueuedCourse,
  )

  useEffect(() => {
    if (!isDriverWorkspace || previousDriverOnlineProfileId.current !== profileState.profile?.id) {
      stopRideAlert()
      setDriverOnline(false)
    }
    previousDriverOnlineProfileId.current = profileState.profile?.id ?? null
  }, [isDriverWorkspace, profileState.profile?.id])

  useEffect(() => {
    const clientId = profileState.profile?.id
    if (!isClientWorkspace || activeTab !== 'Historique' || !clientId) return
    let active = true
    setIsLoadingClientHistory(true)
    void getClientCourseHistory(clientId).then((courses) => {
      if (!active) return
      setClientHistory(courses)
      setClientHistoryError(null)
    }).catch((error: unknown) => {
      if (active) setClientHistoryError(error instanceof Error ? error.message : 'Le chargement de l’historique a échoué.')
    }).finally(() => {
      if (active) setIsLoadingClientHistory(false)
    })
    return () => {
      active = false
    }
  }, [activeTab, isClientWorkspace, profileState.profile?.id])
  const [isRestoringClientCourse, setIsRestoringClientCourse] = useState(() => {
    if (
      !profileState.profile ||
      (!hasClientWorkspace(profileState.profile) && profileState.profile.role !== 'admin') ||
      !profileState.profile.id
    ) return false
    try {
      return window.localStorage.getItem(clientCourseStorageKey) !== null
    } catch {
      return false
    }
  })

  useEffect(() => {
    const expiry = getSubscriptionExpiryDate(
      profileState.profile?.subscription_expires_at ?? profileState.profile?.abonnementExpireLe,
    )
    if (!expiry || expiry.getTime() <= Date.now()) return

    const delay = Math.min(expiry.getTime() - Date.now() + 1, 2_147_483_647)
    const timerId = window.setTimeout(() => setClockNow(Date.now()), delay)
    return () => window.clearTimeout(timerId)
  }, [clockNow, profileState.profile?.subscription_expires_at, profileState.profile?.abonnementExpireLe])

  useEffect(() => {
    const referralCode = new URLSearchParams(window.location.search).get('ref')?.trim()
    if (!referralCode) return
    try {
      window.localStorage.setItem(referralStorageKey, referralCode)
    } catch (error) {
      setReferralMessage(error instanceof Error
        ? `Le code de parrainage du lien n’a pas pu être mémorisé : ${error.message}`
        : 'Le code de parrainage du lien n’a pas pu être mémorisé.')
    }
  }, [])

  useEffect(() => {
    const profile = profileState.profile
    if (profile?.id && profile.referred_by) {
      try {
        window.localStorage.removeItem(referralStorageKey)
      } catch (error) {
        setReferralMessage(error instanceof Error
          ? `Le code de parrainage déjà utilisé n’a pas pu être effacé : ${error.message}`
          : 'Le code de parrainage déjà utilisé n’a pas pu être effacé.')
      }
      return
    }
    if (
      !profile?.id ||
      authenticatedProfileId !== profile.id ||
      profileDataLoadedId !== profile.id ||
      referralApplyInProgress.current
    ) return

    let referralCode: string | null
    try {
      referralCode = window.localStorage.getItem(referralStorageKey)
    } catch (error) {
      setReferralMessage(error instanceof Error
        ? `Le code de parrainage enregistré n’a pas pu être lu : ${error.message}`
        : 'Le code de parrainage enregistré n’a pas pu être lu.')
      return
    }
    if (!referralCode?.trim()) return

    let active = true
    referralApplyInProgress.current = true
    void handleApplyReferralCode(referralCode).then(() => {
      if (active) setReferralMessage(null)
    }).catch((error: unknown) => {
      if (active) {
        setReferralMessage(error instanceof Error
          ? error.message
          : 'La validation automatique du code de parrainage a échoué.')
      }
    }).finally(() => {
      referralApplyInProgress.current = false
    })

    return () => {
      active = false
    }
  }, [authenticatedProfileId, profileDataLoadedId, profileState.profile?.id, profileState.profile?.referred_by])

  useEffect(() => {
    const displayMode = window.matchMedia('(display-mode: standalone)')
    const syncInstalledState = () => {
      const isInstalled = displayMode.matches || (navigator as NavigatorWithStandalone).standalone === true
      setIsAppInstalled(isInstalled)
      if (isInstalled) {
        setDeferredPrompt(null)
      }
    }
    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault()
      if (displayMode.matches || (navigator as NavigatorWithStandalone).standalone === true) return
      setDeferredPrompt(event as BeforeInstallPromptEvent)
    }
    const handleAppInstalled = () => {
      setDeferredPrompt(null)
      setInstallError(null)
      syncInstalledState()
    }

    syncInstalledState()
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
    window.addEventListener('appinstalled', handleAppInstalled)
    displayMode.addEventListener('change', syncInstalledState)

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
      window.removeEventListener('appinstalled', handleAppInstalled)
      displayMode.removeEventListener('change', syncInstalledState)
    }
  }, [])

  const driverActiveCourse = driverCourses.find((course) =>
    course.clientId !== profileState.profile?.id &&
    (course.status === 'acceptee' || course.status === 'en_cours'),
  ) ?? null
  const clientActiveCourse = clientCourse &&
    (clientCourse.status === 'acceptee' || clientCourse.status === 'en_cours')
    ? clientCourse
    : null
  const clientNearbyCourse = clientCourse?.status === 'en_attente'
    ? clientCourse
    : clientActiveCourse
  useEffect(() => {
    const profile = profileState.profile
    const profileId = profile?.id
    if (!profile || !profileId) return

    let active = true
    void getProfileSessionStatus(profileId).then((sessionStatus) => {
      if (!active) return
      if (!sessionStatus.authenticated) {
        setVerifiedAdminProfileId(null)
        try {
          window.localStorage.removeItem(profileStorageKey)
        } catch {
          setProfileState({
            profile: null,
            storageError: 'La session Supabase a expiré et le profil local n’a pas pu être supprimé.',
          })
          return
        }
        setProfileState({
          profile: null,
          storageError: 'Session Supabase absente. Connectez-vous avec votre numéro et votre mot de passe.',
        })
        setAuthenticatedProfileId(null)
        setAccountLinkRequired(false)
        return
      }
      setAccountLinkRequired(sessionStatus.requiresPasswordSetup)
      setAuthenticatedProfileId(profileId)
    }).catch((error: unknown) => {
      if (!active) return
      setProfileState({
        profile: null,
        storageError: error instanceof Error ? error.message : 'La vérification de votre session a échoué.',
      })
    })

    return () => {
      active = false
    }
  }, [profileState.profile])

  useEffect(() => {
    const profile = profileState.profile
    const profileId = profile?.id
    if (!profile || !profileId || authenticatedProfileId !== profileId) return

    let active = true
    void findUserProfile(profileId).then((registeredProfile) => {
      if (!active) return
      if (!registeredProfile) {
        setVerifiedAdminProfileId(null)
        try {
          window.localStorage.removeItem(profileStorageKey)
          setProfileDataLoadedId(null)
          setProfileState({ profile: null, storageError: null })
        } catch {
          setProfileDataLoadedId(null)
          setProfileState({
            profile: null,
            storageError: 'Le profil Supabase est absent et le profil local n’a pas pu être supprimé.',
          })
        }
        void signOutProfileSession().catch((signOutError: unknown) => {
          if (active) {
            setProfileState({
              profile: null,
              storageError: signOutError instanceof Error
                ? `Votre compte n’existe plus dans Supabase et la session n’a pas pu être fermée : ${signOutError.message}`
                : 'Votre compte n’existe plus dans Supabase et la session n’a pas pu être fermée.',
            })
          }
        })
        return
      }
      if (registeredProfile.id !== profileId) {
        setVerifiedAdminProfileId(null)
        setProfileDataLoadedId(profileId)
        setProfileState({
          profile,
          storageError: 'Le profil enregistré localement est utilisé car sa lecture dans Supabase est indisponible.',
        })
        return
      }
      setVerifiedAdminProfileId(registeredProfile.role === 'admin' ? registeredProfile.id : null)
      const restoredProfile = { ...profile, ...registeredProfile }
      const profileChanged =
        profile.role !== restoredProfile.role ||
        profile.est_client !== restoredProfile.est_client ||
        profile.est_conducteur !== restoredProfile.est_conducteur ||
        profile.vehicleType !== restoredProfile.vehicleType ||
        profile.firstName !== restoredProfile.firstName ||
        profile.lastName !== restoredProfile.lastName ||
        profile.phone !== restoredProfile.phone ||
        profile.abonnementExpireLe !== restoredProfile.abonnementExpireLe ||
        profile.subscription_status !== restoredProfile.subscription_status ||
        profile.subscription_expires_at !== restoredProfile.subscription_expires_at ||
        profile.last_payment_provider !== restoredProfile.last_payment_provider ||
        profile.codeParrainage !== restoredProfile.codeParrainage ||
        profile.referral_code !== restoredProfile.referral_code ||
        profile.referred_by !== restoredProfile.referred_by ||
        profile.referral_bonus_days !== restoredProfile.referral_bonus_days
      if (!profileChanged) {
        setProfileDataLoadedId(profileId)
        return
      }
      try {
        window.localStorage.setItem(profileStorageKey, JSON.stringify(restoredProfile))
        setProfileDataLoadedId(profileId)
        setProfileState({ profile: restoredProfile, storageError: null })
      } catch {
        setProfileDataLoadedId(profileId)
        setProfileState({
          profile: restoredProfile,
          storageError: 'Profil récupéré depuis Supabase, mais impossible de le mémoriser sur cet appareil.',
        })
      }
    }).catch((error: unknown) => {
      if (active) {
        setVerifiedAdminProfileId(null)
        setProfileDataLoadedId(profileId)
        setProfileState({
          profile,
          storageError: error instanceof Error ? error.message : 'La récupération du profil a échoué.',
        })
      }
    })

    return () => {
      active = false
    }
  }, [profileState.profile, authenticatedProfileId])

  useEffect(() => {
    const profile = profileState.profile
    if (!profile || !isClientWorkspace || !profile.id) {
      return
    }

    let active = true
    try {
      const savedCourseId = window.localStorage.getItem(clientCourseStorageKey)
      if (!savedCourseId) return

      void getClientCourse(savedCourseId, profile.id).then((course) => {
        if (!active) return
        setClientCourse(course)
        if (!course) {
          window.localStorage.removeItem(clientCourseStorageKey)
          window.localStorage.removeItem(clientCourseDeadlineStorageKey)
        } else if (course.status === 'en_attente' && !window.localStorage.getItem(clientCourseDeadlineStorageKey)) {
          window.localStorage.setItem(clientCourseDeadlineStorageKey, String(Date.now() + clientCourseTimeoutMs))
        }
        setClientCourseError(null)
      }).catch((error: unknown) => {
        if (active) {
          setClientCourseError(error instanceof Error ? error.message : 'Le chargement de votre course a échoué.')
        }
      }).finally(() => {
        if (active) setIsRestoringClientCourse(false)
      })
    } catch (error) {
      queueMicrotask(() => {
        setIsRestoringClientCourse(false)
        if (active) {
          setClientCourseError(error instanceof Error ? error.message : 'Impossible de restaurer votre course.')
        }
      })
    }

    return () => {
      active = false
    }
  }, [isClientWorkspace, profileState.profile])

  useEffect(() => {
    const courseId = clientCourse?.id
    const clientId = profileState.profile?.id
    if (!courseId || !clientId || !isClientWorkspace) return

    let active = true
    let requestPending = false
    const advancedBatchKeys = new Set<string>()
    const refreshCourse = async () => {
      if (requestPending) return
      requestPending = true
      try {
        let course = await getClientCourse(courseId, clientId)
        if (!active || !course) return

        const batchDriverIds = course.batchDriverIds
        const refusedDriverIds = course.refusedBy
        const allCurrentDriversRefused = batchDriverIds.length > 0 &&
          batchDriverIds.every((driverId) => refusedDriverIds.includes(driverId))
        const batchExpired = !course.batchExpiresAt ||
          Date.parse(course.batchExpiresAt) <= Date.now()
        if (
          course.status === 'en_attente' &&
          (batchExpired || allCurrentDriversRefused)
        ) {
          const batchKey = `${course.batchNumber}:${course.batchExpiresAt ?? ''}:${course.refusedBy.join(',')}`
          if (!advancedBatchKeys.has(batchKey)) {
            course = await advanceCourseBatch(course.id)
            advancedBatchKeys.add(batchKey)
          }
        }

        if (active) {
          setClientCourse((currentCourse) =>
            currentCourse?.id === course.id &&
            currentCourse.status === 'aucun_conducteur' &&
            course.status === 'en_attente'
              ? currentCourse
              : course,
          )
          setClientCourseError(null)
        }
      } catch (error) {
        if (active) {
          setClientCourseError(error instanceof Error ? error.message : 'La mise à jour de votre course a échoué.')
        }
      } finally {
        requestPending = false
      }
    }
    const unsubscribe = subscribeToClientCourse(courseId, () => {
      void refreshCourse()
    }, (message) => {
      if (active) setClientCourseError(message)
    })
    void refreshCourse()
    const pollId = window.setInterval(() => void refreshCourse(), 5_000)

    return () => {
      active = false
      window.clearInterval(pollId)
      unsubscribe()
    }
  }, [clientCourse?.id, isClientWorkspace, profileState.profile])

  useEffect(() => {
    if (!clientCourse) {
      lastObservedCourseStatus.current = null
      return
    }

    const previous = lastObservedCourseStatus.current
    lastObservedCourseStatus.current = {
      courseId: clientCourse.id,
      status: clientCourse.status,
      driverId: clientCourse.driverId,
    }
    if (!previous || previous.courseId !== clientCourse.id || previous.status !== 'en_attente') return

    const accepted = clientCourse.status === 'acceptee' ||
      (clientCourse.status === 'en_cours' && Boolean(clientCourse.driverId))
    const refused = clientCourse.status === 'refusee' || clientCourse.status === 'aucun_conducteur'
    if (!accepted && !refused) return

    const status = clientCourse.status
    if (
      lastNotifiedStatus.current?.courseId === clientCourse.id &&
      lastNotifiedStatus.current.status === status
    ) return
    lastNotifiedStatus.current = { courseId: clientCourse.id, status }

    const key = `${clientCourse.id}:${status}`
    const notification: ClientCourseNotification = {
      key,
      kind: accepted ? 'accepted' : 'refused',
      message: accepted
        ? 'Course acceptée ! Votre conducteur est en route.'
        : 'Demande refusée : aucun conducteur n’est disponible pour le moment.',
    }
    setClientNotification(notification)
    playNotificationSound(accepted ? 'accepted' : 'refused')
    showNativeNotification(notification)

    if (accepted && clientCourse.driverId) {
      void getCourseDriverContact(clientCourse.id).then((contact) => {
        if (!contact) return
        setClientNotification((current) =>
          current?.key === key
            ? { ...current, driverName: contact.name, driverPhone: contact.phone }
            : current,
        )
      }).catch((error: unknown) => {
        setClientCourseError(error instanceof Error ? error.message : 'Les coordonnées du conducteur n’ont pas pu être chargées.')
      })
    }
  }, [clientCourse?.id, clientCourse?.status, clientCourse?.driverId])

  useEffect(() => {
    if (!clientCourse) return
    if (clientCourse.status !== 'en_attente') {
      try {
        window.localStorage.removeItem(clientCourseDeadlineStorageKey)
      } catch {
        setClientCourseError('Impossible de mettre à jour le délai de suivi sur cet appareil.')
      }
      return
    }

    let active = true
    let deadline = Date.now() + clientCourseTimeoutMs
    try {
      const savedDeadline = Number(window.localStorage.getItem(clientCourseDeadlineStorageKey))
      if (Number.isFinite(savedDeadline) && savedDeadline > 0) {
        deadline = savedDeadline
      } else {
        window.localStorage.setItem(clientCourseDeadlineStorageKey, String(deadline))
      }
    } catch {
      setClientCourseError('Le délai de suivi ne peut pas être mémorisé sur cet appareil.')
    }
    const timeoutId = window.setTimeout(() => {
      void expirePendingCourse(clientCourse.id).then((course) => {
        if (active) setClientCourse(course)
      }).catch((error: unknown) => {
        if (!active) return
        setClientCourse((currentCourse) =>
          currentCourse?.id === clientCourse.id && currentCourse.status === 'en_attente'
            ? { ...currentCourse, status: 'aucun_conducteur' }
            : currentCourse,
        )
        try {
          window.localStorage.removeItem(clientCourseDeadlineStorageKey)
        } catch {
          setClientCourseError('La course a expiré, mais le délai n’a pas pu être mémorisé.')
        }
        setClientCourseError(error instanceof Error ? error.message : 'La demande a expiré, mais son statut n’a pas pu être enregistré.')
      })
    }, Math.max(0, deadline - Date.now()))

    return () => {
      active = false
      window.clearTimeout(timeoutId)
    }
  }, [clientCourse?.id, clientCourse?.status])

  useEffect(() => {
    const profile = profileState.profile
    const driverId = profile?.id
    const vehicleType = driverVehicleType
    if (!isDriverWorkspace || !driverId || !vehicleType) return
    if (pendingRideBaselineDriverId.current !== driverId) {
      pendingRideBaselineDriverId.current = driverId
      seenPendingRideIds.current.clear()
      hasPendingRideBaseline.current = false
    }
    if (!driverSubscriptionActive) {
      setDriverCourses((courses) => courses.filter((course) => course.status !== 'en_attente'))
      setDriverCoursesError(null)
      setIsLoadingDriverCourses(false)
      return
    }

    let active = true
    let requestPending = false
    const attemptedBatchKeys = new Set<string>()
    setIsLoadingDriverCourses(true)
    const loadCourses = async () => {
      if (requestPending) return
      requestPending = true
      try {
        let courses = await getDriverCourses(driverId, vehicleType)
        if (active) {
          let advanced = false
          for (const course of courses) {
            if (course.status !== 'en_attente') continue
            const allCurrentDriversRefused = course.batchDriverIds.length > 0 &&
              course.batchDriverIds.every((currentDriverId) => course.refusedBy.includes(currentDriverId))
            const batchExpired = !course.batchExpiresAt ||
              Date.parse(course.batchExpiresAt) <= Date.now()
            if (!batchExpired && !allCurrentDriversRefused) continue

            const batchKey = `${course.id}:${course.batchNumber}:${course.batchExpiresAt ?? ''}:${course.refusedBy.join(',')}`
            if (attemptedBatchKeys.has(batchKey)) continue
            const updatedCourse = await advanceCourseBatch(course.id)
            attemptedBatchKeys.add(batchKey)
            advanced ||= updatedCourse.batchNumber !== course.batchNumber ||
              updatedCourse.batchExpiresAt !== course.batchExpiresAt ||
              updatedCourse.batchDriverIds.join(',') !== course.batchDriverIds.join(',')
          }
          if (advanced) {
            courses = await getDriverCourses(driverId, vehicleType)
          }
          const pendingCourses = courses.filter((course) =>
            course.status === 'en_attente' && course.clientId !== driverId,
          )
          if (!hasPendingRideBaseline.current) {
            pendingCourses.forEach((course) => seenPendingRideIds.current.add(course.id))
            hasPendingRideBaseline.current = true
          } else {
            const newCourses = pendingCourses.filter((course) => !seenPendingRideIds.current.has(course.id))
            pendingCourses.forEach((course) => seenPendingRideIds.current.add(course.id))
            if (newCourses.length > 0 && driverOnline) void playNewRideAlert()
          }
          setDriverCourses(courses)
          setDriverCoursesError(null)
        }
      } catch (error) {
        if (active) {
          setDriverCoursesError(error instanceof Error ? error.message : 'Le chargement des courses a échoué.')
        }
      } finally {
        requestPending = false
        if (active) setIsLoadingDriverCourses(false)
      }
    }

    void loadCourses()
    const unsubscribe = subscribeToCourseChanges(() => {
      void loadCourses()
    }, (message) => {
      if (active) setDriverCoursesError(message)
    })
    const pollId = window.setInterval(() => {
      void loadCourses()
    }, 5_000)

    return () => {
      active = false
      window.clearInterval(pollId)
      unsubscribe()
    }
  }, [driverOnline, driverSubscriptionActive, driverVehicleType, isDriverWorkspace, profileState.profile, driverRefreshKey])

  useEffect(() => {
    const driverId = profileState.profile?.id
    const course = driverActiveCourse
    if (
      !isDriverWorkspace ||
      !driverId ||
      authenticatedProfileId !== driverId ||
      !course
    ) return

    let active = true
    const refreshCourse = () => {
      void getDriverCourse(course.id, driverId).then((updatedCourse) => {
        if (!active) return
        if (updatedCourse) {
          setDriverCourses((courses) => {
            const courseIndex = courses.findIndex((currentCourse) => currentCourse.id === updatedCourse.id)
            if (courseIndex === -1) return [...courses, updatedCourse]
            return courses.map((currentCourse) =>
              currentCourse.id === updatedCourse.id ? updatedCourse : currentCourse,
            )
          })
        }
        setDriverCoursesError(null)
      }).catch((error: unknown) => {
        if (active) {
          setDriverCoursesError(error instanceof Error ? error.message : 'La mise à jour de la course active a échoué.')
        }
      })
    }
    const unsubscribe = subscribeToActiveCourse(course.id, refreshCourse, (message) => {
      if (active) setDriverCoursesError(message)
    })
    refreshCourse()
    const pollId = window.setInterval(refreshCourse, 3_000)
    return () => {
      active = false
      window.clearInterval(pollId)
      unsubscribe()
    }
  }, [authenticatedProfileId, driverActiveCourse?.id, isDriverWorkspace, profileState.profile?.id])

  useEffect(() => {
    const course = isDriverWorkspace
      ? driverActiveCourse
      : clientActiveCourse
    const courseDriverPosition = course
      ? getFreshCoursePoint(course.driverLat, course.driverLng, course.driverLocationUpdatedAt)
      : null
    if (!course?.driverId || courseDriverPosition) {
      setCourseDriverPresence(null)
      setCourseDriverPresenceError(null)
      return
    }

    let active = true
    setCourseDriverPresence(null)
    setCourseDriverPresenceError(null)
    const refreshDriverPresence = () => {
      void getCourseDriverPresence(course.id).then((position) => {
        if (!active) return
        setCourseDriverPresenceError(null)
        setCourseDriverPresence(position ? { courseId: course.id, position } : null)
      }).catch((error: unknown) => {
        if (active) {
          setCourseDriverPresenceError(error instanceof Error
            ? error.message
            : 'La récupération de la position GPS du conducteur a échoué.')
        }
      })
    }
    refreshDriverPresence()
    const refreshInterval = window.setInterval(refreshDriverPresence, 5_000)

    return () => {
      active = false
      window.clearInterval(refreshInterval)
    }
  }, [
    clientActiveCourse?.driverId,
    clientActiveCourse?.driverLat,
    clientActiveCourse?.driverLocationUpdatedAt,
    clientActiveCourse?.driverLng,
    clientActiveCourse?.id,
    driverActiveCourse?.driverId,
    driverActiveCourse?.driverLat,
    driverActiveCourse?.driverLocationUpdatedAt,
    driverActiveCourse?.driverLng,
    driverActiveCourse?.id,
    isDriverWorkspace,
  ])

  useEffect(() => {
    const driverId = profileState.profile?.id
    const course = driverActiveCourse
    const subscriptionActive = driverSubscriptionActive
    if (
      !isDriverWorkspace ||
      !driverId ||
      !driverVehicleType ||
      authenticatedProfileId !== driverId ||
      ((!subscriptionActive || !driverOnline) && !course)
    ) {
      setDriverGpsActive(false)
      setDriverGpsWarning(
        isDriverWorkspace && !subscriptionActive
          ? 'Abonnement requis pour passer en ligne. Activez-le ci-dessus.'
          : isDriverWorkspace && !driverOnline && !course
            ? 'Passez en ligne pour partager votre position et recevoir des demandes.'
            : null,
      )
      setDriverPosition(null)
      setDriverGpsAccuracy(null)
      return
    }

    let active = true
    setDriverGpsActive(false)
    setDriverGpsWarning(null)
    setDriverGpsAccuracy(null)
    const gpsWatcher = watchGpsPosition((position) => {
      const { latitude, longitude } = position.coords
      const point: GeoPoint = [latitude, longitude]
      setDriverPosition(point)
      setDriverGpsAccuracy(position.coords.accuracy)
      setDriverGpsWarning(null)
      const updates: Promise<void>[] = []
      if (subscriptionActive && driverOnline) {
        updates.push(updateDriverPresence(latitude, longitude, driverVehicleType))
      }
      if (course) {
        updates.push(updateDriverCourseLocation(course.id, latitude, longitude))
      }
      void Promise.all(updates).then(() => {
        if (active) {
          setDriverGpsActive(true)
          setDriverGpsWarning(null)
        }
      }).catch((error: unknown) => {
        if (active) {
          setDriverGpsActive(false)
          setDriverGpsWarning(error instanceof Error ? error.message : 'L’envoi de la position du conducteur a échoué.')
        }
      })
    }, (message) => {
      setDriverGpsActive(false)
      setDriverGpsWarning(message)
    })
    gpsRefresh.current = gpsWatcher.refresh

    return () => {
      active = false
      if (gpsRefresh.current === gpsWatcher.refresh) gpsRefresh.current = null
      gpsWatcher.stop()
    }
  }, [authenticatedProfileId, driverActiveCourse?.id, driverActiveCourse?.status, driverOnline, driverSubscriptionActive, driverVehicleType, isDriverWorkspace, profileState.profile?.id])

  useEffect(() => {
    const clientId = profileState.profile?.id
    const course = clientActiveCourse
    if (
      !isClientWorkspace ||
      !clientId ||
      authenticatedProfileId !== clientId
    ) {
      setClientGpsActive(false)
      setClientGpsWarning(null)
      setClientPosition(null)
      setClientGpsAccuracy(null)
      setNearbyDrivers([])
      setNearbyDriversError(null)
      setNearbySearch({ radiusKm: null, driverCount: 0, isSearching: false, locationSource: null })
      return
    }

    let active = true
    let searchInProgress = false
    let searchGeneration = 0
    let latestPosition: GeoPoint | null = null
    const pickupPoint = clientNearbyCourse?.status === 'en_attente'
      ? getValidGpsPoint(getCoursePoint(clientNearbyCourse.pickupLat, clientNearbyCourse.pickupLng))
      : null
    setClientGpsActive(false)
    setClientGpsWarning(null)
    setClientGpsAccuracy(null)
    setNearbyDrivers([])
    setNearbyDriversError(null)
    setNearbySearch({
      radiusKm: null,
      driverCount: 0,
      isSearching: false,
      locationSource: null,
    })
    const refreshNearbyDrivers = async (gpsPoint: GeoPoint | null) => {
      if (searchInProgress) return
      const point = pickupPoint ?? gpsPoint
      if (!point) return

      searchInProgress = true
      const requestId = ++searchGeneration
      const locationSource = pickupPoint ? 'pickup' : 'gps'
      try {
        for (const radiusKm of nearbyDriverSearchRadiiKm) {
          if (!active || requestId !== searchGeneration) return
          setNearbySearch({
            radiusKm,
            driverCount: 0,
            isSearching: true,
            locationSource,
          })
          const vehicleType = clientNearbyCourse?.vehicleType ?? clientVehicleType
          const drivers = await getNearbyDrivers(point[0], point[1], radiusKm, vehicleType)
          if (!active || requestId !== searchGeneration) return
          const nearby = drivers
            .map((driver) => ({
              ...driver,
              distanceKm: getDistanceKm(point, [driver.latitude, driver.longitude]),
            }))
            .filter((driver) => driver.distanceKm <= radiusKm && driver.distanceKm <= nearbyDriverRadiusKm)
            .sort((left, right) => left.distanceKm - right.distanceKm)
          setNearbyDrivers(nearby)
          setNearbyDriversError(null)
          setNearbySearch({
            radiusKm,
            driverCount: nearby.length,
            isSearching: nearby.length === 0 && radiusKm < nearbyDriverRadiusKm,
            locationSource,
          })
          if (nearby.length > 0 || radiusKm === nearbyDriverRadiusKm) return
        }
      } catch (error) {
        if (active && requestId === searchGeneration) {
          setNearbySearch((current) => ({ ...current, isSearching: false }))
          setNearbyDriversError(error instanceof Error
            ? error.message
            : 'La recherche des conducteurs proches a échoué.')
        }
      } finally {
        searchInProgress = false
      }
    }

    if (pickupPoint) void refreshNearbyDrivers(pickupPoint)
    const gpsWatcher = watchGpsPosition((position) => {
      const point: GeoPoint = [position.coords.latitude, position.coords.longitude]
      latestPosition = point
      setClientPosition(point)
      setClientGpsAccuracy(position.coords.accuracy)
      setClientGpsActive(true)
      setClientGpsWarning(null)
      void refreshNearbyDrivers(point)
      if (!course) {
        return
      }
      void updateClientCourseLocation(course.id, point[0], point[1]).then(() => {
        if (active) {
          setClientGpsActive(true)
          setClientGpsWarning(null)
        }
      }).catch((error: unknown) => {
        if (active) {
          setClientGpsActive(false)
          setClientGpsWarning(error instanceof Error ? error.message : 'L’envoi de votre position a échoué.')
        }
      })
    }, (message) => {
      setClientGpsActive(false)
      setClientGpsWarning(message)
    })
    gpsRefresh.current = gpsWatcher.refresh
    const nearbyRefreshId = window.setInterval(() => {
      if (pickupPoint || latestPosition) void refreshNearbyDrivers(latestPosition)
    }, 5_000)

    return () => {
      active = false
      window.clearInterval(nearbyRefreshId)
      if (gpsRefresh.current === gpsWatcher.refresh) gpsRefresh.current = null
      gpsWatcher.stop()
    }
  }, [
    authenticatedProfileId,
    clientActiveCourse?.id,
    clientActiveCourse?.status,
    clientNearbyCourse?.id,
    clientNearbyCourse?.pickupLat,
    clientNearbyCourse?.pickupLng,
    clientNearbyCourse?.status,
    clientNearbyCourse?.vehicleType,
    clientVehicleType,
    profileState.profile?.id,
    isClientWorkspace,
  ])

  async function handleOnboardingComplete(profile: UserProfile, password: string): Promise<void> {
    if (profile.parrainePar?.trim()) {
      try {
        window.localStorage.setItem(referralStorageKey, profile.parrainePar.trim())
      } catch (error) {
        throw new Error(error instanceof Error
          ? `Le code de parrainage n’a pas pu être mémorisé : ${error.message}`
          : 'Le code de parrainage n’a pas pu être mémorisé.')
      }
    }
    const registeredProfile = await registerProfile(profile, password)
    const savedProfile = { ...profile, ...registeredProfile }
    delete savedProfile.parrainePar
    setActiveWorkspace(getDefaultWorkspace(savedProfile))
    setAccountLinkRequired(false)
    setVerifiedAdminProfileId(registeredProfile.role === 'admin' ? registeredProfile.id : null)

    try {
      window.localStorage.setItem(profileStorageKey, JSON.stringify(savedProfile))
      setAuthenticatedProfileId(registeredProfile.id)
      setProfileDataLoadedId(registeredProfile.id)
      setProfileState({ profile: savedProfile, storageError: null })
    } catch {
      setAuthenticatedProfileId(registeredProfile.id)
      setProfileDataLoadedId(registeredProfile.id)
      setProfileState({
        profile: savedProfile,
        storageError: 'Profil créé dans Supabase, mais impossible de le mémoriser sur cet appareil.',
      })
    }
  }

  async function handleApplyReferralCode(code: string): Promise<void> {
    const profile = profileState.profile
    if (!profile?.id) {
      throw new Error('Connectez-vous pour appliquer un code de parrainage.')
    }
    if (profile.referred_by) {
      throw new Error('Un code de parrainage est déjà associé à votre compte.')
    }

    await applyReferralCode(code)
    try {
      window.localStorage.removeItem(referralStorageKey)
    } catch (error) {
      setReferralMessage(error instanceof Error
        ? `Le code a été appliqué, mais sa suppression du stockage local a échoué : ${error.message}`
        : 'Le code a été appliqué, mais sa suppression du stockage local a échoué.')
    }

    const refreshedProfile = await findUserProfile(profile.id)
    if (!refreshedProfile) {
      throw new Error('Le code a été appliqué, mais le profil n’a pas pu être rechargé.')
    }
    if (!refreshedProfile.referred_by) {
      throw new Error('Le code a été appliqué, mais Supabase n’a pas confirmé le parrain associé au profil.')
    }

    const savedProfile = { ...profile, ...refreshedProfile }
    setProfileDataLoadedId(profile.id)
    try {
      window.localStorage.setItem(profileStorageKey, JSON.stringify(savedProfile))
      setProfileState({ profile: savedProfile, storageError: null })
    } catch (error) {
      setProfileState({
        profile: savedProfile,
        storageError: error instanceof Error
          ? `Code validé, mais impossible de mémoriser le profil : ${error.message}`
          : 'Code validé, mais impossible de mémoriser le profil.',
      })
    }
    setReferralMessage(null)
  }

  async function handleProfileLogin(identifier: string, password: string): Promise<void> {
    const profile = await signInProfileSession(identifier, password)
    setActiveWorkspace(getDefaultWorkspace(profile))
    setAccountLinkRequired(false)
    setVerifiedAdminProfileId(profile.role === 'admin' ? profile.id : null)
    if (profile.role === 'admin') {
      setAdminView('admin')
      try {
        setIsRestoringClientCourse(window.localStorage.getItem(clientCourseStorageKey) !== null)
      } catch {
        setIsRestoringClientCourse(false)
        setClientCourseError('Impossible de vérifier la course client enregistrée sur cet appareil.')
      }
    }
    setAuthenticatedProfileId(profile.id)
    setProfileDataLoadedId(profile.id)
    try {
      window.localStorage.setItem(profileStorageKey, JSON.stringify(profile))
      setProfileState({ profile, storageError: null })
    } catch {
      setProfileState({
        profile,
        storageError: 'Connexion réussie, mais impossible de mémoriser le profil sur cet appareil.',
      })
    }
  }

  function handleAdminViewChange(view: AdminView): void {
    setAdminView(view)
    setActiveTab('Course')
    if (view !== 'client') return
    try {
      setIsRestoringClientCourse(window.localStorage.getItem(clientCourseStorageKey) !== null)
    } catch {
      setIsRestoringClientCourse(false)
      setClientCourseError('Impossible de vérifier la course client enregistrée sur cet appareil.')
    }
  }

  async function handleWorkspaceSwitch(mode: 'client' | 'driver'): Promise<void> {
    const profile = profileState.profile
    if (!profile?.id || profile.role === 'admin') {
      throw new Error('Un profil client ou conducteur connecté est requis.')
    }

    const alreadyEnabled = mode === 'client'
      ? hasClientWorkspace(profile)
      : hasDriverWorkspace(profile)
    if (!alreadyEnabled) {
      await enableUserMode(mode === 'driver' ? 'conducteur' : 'client')
      let refreshedProfile: UserProfile | null
      try {
        refreshedProfile = await findUserProfile(profile.id)
      } catch (error) {
        throw new Error(error instanceof Error
          ? `L’espace a été activé, mais le profil n’a pas pu être rechargé : ${error.message}`
          : 'L’espace a été activé, mais le profil n’a pas pu être rechargé.')
      }
      if (!refreshedProfile) {
        throw new Error('L’espace a été activé, mais le profil est introuvable dans Supabase.')
      }
      const modeEnabled = mode === 'client'
        ? hasClientWorkspace(refreshedProfile)
        : hasDriverWorkspace(refreshedProfile)
      if (!modeEnabled) {
        throw new Error('Supabase n’a pas confirmé l’activation du nouvel espace.')
      }

      setProfileDataLoadedId(profile.id)
      try {
        window.localStorage.setItem(profileStorageKey, JSON.stringify(refreshedProfile))
        setProfileState({ profile: refreshedProfile, storageError: null })
      } catch {
        setProfileState({
          profile: refreshedProfile,
          storageError: 'Espace activé, mais impossible de mémoriser le profil sur cet appareil.',
        })
      }
    }

    setActiveWorkspace(mode)
    setActiveTab('Course')
    if (mode === 'client') {
      try {
        setIsRestoringClientCourse(window.localStorage.getItem(clientCourseStorageKey) !== null)
      } catch {
        setIsRestoringClientCourse(false)
        setClientCourseError('Impossible de vérifier la course client enregistrée sur cet appareil.')
      }
    }
  }

  async function handleRideAlertButton(): Promise<void> {
    setDriverAlertError(null)
    setIsUnlockingRideAudio(true)
    try {
      const unlocked = await unlockRideAudio()
      const audioIsReady = unlocked && isAudioUnlocked()
      setRideAlertAudioUnlocked(audioIsReady)
      if (!audioIsReady) {
        setDriverAlertError('Le son ne peut pas être activé sur cet appareil. Vérifiez les autorisations audio du navigateur.')
        return
      }
      await playRideAlertTest()
    } finally {
      setIsUnlockingRideAudio(false)
    }
  }

  async function handleDriverOnlineToggle(): Promise<void> {
    if (driverOnline) {
      stopRideAlert()
      setDriverOnline(false)
      return
    }
    if (!driverSubscriptionActive) return

    setDriverAlertError(null)
    setIsUnlockingRideAudio(true)
    try {
      const unlocked = await unlockRideAudio()
      setRideAlertAudioUnlocked(unlocked && isAudioUnlocked())
      if (!unlocked) {
        setDriverAlertError('Le son n’a pas pu être activé. Autorisez le son du navigateur pour entendre les demandes.')
      }
      setDriverOnline(true)
      gpsRefresh.current?.()
      if (driverCourses.some((course) =>
        course.clientId !== profileState.profile?.id &&
        course.status === 'en_attente' &&
        course.vehicleType === driverVehicleType,
      )) {
        void playNewRideAlert()
      }
    } finally {
      setIsUnlockingRideAudio(false)
    }
  }

  async function handleDriverSubscriptionActivation(code: string): Promise<void> {
    const profile = profileState.profile
    if (!profile || !hasDriverWorkspace(profile) || !profile.id) {
      throw new Error('Profil conducteur introuvable pour activer l’abonnement.')
    }

    const activation = await activateDriverSubscription(code)
    let refreshedProfile: UserProfile | null = null
    let refreshWarning: string | null = null
    try {
      refreshedProfile = await findUserProfile(profile.id)
      if (!refreshedProfile) {
        refreshWarning = 'Le profil conducteur n’a pas été renvoyé après l’activation.'
      }
    } catch (error) {
      refreshWarning = error instanceof Error
        ? `Le profil conducteur n’a pas pu être rechargé : ${error.message}`
        : 'Le profil conducteur n’a pas pu être rechargé.'
    }

    const savedProfile: UserProfile = {
      ...profile,
      ...(refreshedProfile ?? {}),
      abonnementExpireLe: activation.expires_at,
      subscription_status: 'active',
      subscription_expires_at: activation.expires_at,
    }
    setProfileDataLoadedId(profile.id)
    try {
      window.localStorage.setItem(profileStorageKey, JSON.stringify(savedProfile))
      setProfileState({ profile: savedProfile, storageError: refreshWarning })
    } catch {
      setProfileState({
        profile: savedProfile,
        storageError: refreshWarning
          ? `${refreshWarning} Impossible aussi de mémoriser le profil sur cet appareil.`
          : 'Abonnement activé, mais impossible de mémoriser le profil sur cet appareil.',
      })
    }
  }

  async function handleLinkProfilePassword(password: string): Promise<void> {
    const profile = profileState.profile
    if (!profile) throw new Error('Profil introuvable pour sécuriser le compte.')
    await linkProfilePassword(profile, password)
    setAccountLinkRequired(false)
  }

  async function handleLogout(): Promise<void> {
    if (accountLinkRequired) return
    try {
      window.localStorage.removeItem(profileStorageKey)
      await signOutProfileSession()
    } catch (error) {
      setProfileState((currentState) => ({
        ...currentState,
        storageError: error instanceof Error
          ? `Impossible de supprimer le profil enregistré : ${error.message}`
          : 'Impossible de supprimer le profil enregistré.',
      }))
      return
    }

    window.location.reload()
  }

  async function handleInstallApp(): Promise<void> {
    const prompt = deferredPrompt
    if (!prompt || isAppInstalled) return

    setInstallError(null)
    try {
      await prompt.prompt()
      await prompt.userChoice
      setDeferredPrompt(null)
    } catch (error) {
      setDeferredPrompt(null)
      setInstallError(error instanceof Error
        ? `Impossible de lancer l’installation : ${error.message}`
        : 'Impossible de lancer l’installation de l’application.')
    }
  }

  async function handleCreateCourse(route: RideRoute): Promise<void> {
    if (!profileState.profile?.id) {
      throw new Error('Profil client en cours de chargement. Veuillez réessayer dans un instant.')
    }
    requestNotificationPermission()
    prepareNotificationAudio()
    const course = await createCourse(profileState.profile, route)
    try {
      window.localStorage.setItem(clientCourseStorageKey, course.id)
      window.localStorage.setItem(clientCourseDeadlineStorageKey, String(Date.now() + clientCourseTimeoutMs))
    } catch {
      setClientCourseError('La course est créée, mais son suivi ne sera pas restauré après fermeture de la page.')
    }
    setClientNotification(null)
    setClientCourse(course)
  }

  async function handleCancelClientCourse(): Promise<void> {
    const clientId = profileState.profile?.id
    if (!clientCourse || !clientId) throw new Error('Profil client introuvable.')
    const updatedCourse = await cancelClientCourse(clientCourse.id, clientId)
    setClientCourse(updatedCourse)
  }

  function handleNewClientRide(): void {
    setClientCourseError(null)
    setClientNotification(null)
    try {
      window.localStorage.removeItem(clientCourseStorageKey)
      window.localStorage.removeItem(clientCourseDeadlineStorageKey)
    } catch {
      setClientCourseError('Impossible de supprimer la course mémorisée sur cet appareil.')
    }
    setClientCourse(null)
  }

  function requestNotificationPermission(): void {
    if (!('Notification' in window) || Notification.permission !== 'default') return
    try {
      void Notification.requestPermission().catch((error: unknown) => {
        setClientCourseError(error instanceof Error
          ? `La demande d’autorisation de notification a échoué : ${error.message}`
          : 'La demande d’autorisation de notification a échoué.')
      })
    } catch (error) {
      setClientCourseError(error instanceof Error
        ? `La demande d’autorisation de notification a échoué : ${error.message}`
        : 'La demande d’autorisation de notification a échoué.')
    }
  }

  function prepareNotificationAudio(): void {
    if (typeof window.AudioContext !== 'function') return
    try {
      const context = notificationAudioContext.current ?? new window.AudioContext()
      notificationAudioContext.current = context
      if (context.state === 'suspended') {
        void context.resume().catch((error: unknown) => {
          setClientCourseError(error instanceof Error
            ? `L’activation du son de notification a échoué : ${error.message}`
            : 'L’activation du son de notification a échoué.')
        })
      }
    } catch (error) {
      setClientCourseError(error instanceof Error
        ? `Le son de notification n’a pas pu être activé : ${error.message}`
        : 'Le son de notification n’a pas pu être activé.')
    }
  }

  function playNotificationSound(kind: 'accepted' | 'refused'): void {
    const context = notificationAudioContext.current
    if (!context) return

    const play = () => {
      const start = context.currentTime
      const notes = kind === 'accepted' ? [523.25, 659.25, 783.99] : [440]
      notes.forEach((frequency, index) => {
        const noteStart = start + index * 0.14
        const oscillator = context.createOscillator()
        const gain = context.createGain()
        oscillator.type = 'sine'
        oscillator.frequency.setValueAtTime(frequency, noteStart)
        gain.gain.setValueAtTime(0.0001, noteStart)
        gain.gain.linearRampToValueAtTime(kind === 'accepted' ? 0.075 : 0.04, noteStart + 0.02)
        gain.gain.linearRampToValueAtTime(0.0001, noteStart + 0.16)
        oscillator.connect(gain)
        gain.connect(context.destination)
        oscillator.start(noteStart)
        oscillator.stop(noteStart + 0.17)
      })
    }

    if (context.state === 'running') {
      play()
    } else if (context.state === 'suspended') {
      void context.resume().then(play).catch((error: unknown) => {
        setClientCourseError(error instanceof Error
          ? `Le son de notification n’a pas pu être joué : ${error.message}`
          : 'Le son de notification n’a pas pu être joué.')
      })
    }
  }

  function showNativeNotification(notification: ClientCourseNotification): void {
    if (!('Notification' in window) || Notification.permission !== 'granted') return
    try {
      const nativeNotification = new Notification(
        notification.kind === 'accepted' ? 'Course acceptée' : 'Demande refusée',
        {
          body: notification.message,
          icon: '/pwa-icon.svg',
          tag: notification.key,
        },
      )
      nativeNotification.onclick = () => window.focus()
    } catch (error) {
      setClientCourseError(error instanceof Error
        ? `La notification native n’a pas pu être affichée : ${error.message}`
        : 'La notification native n’a pas pu être affichée.')
    }
  }

  if (!profileState.profile) {
    return (
      <Onboarding
        onComplete={handleOnboardingComplete}
        onLogin={handleProfileLogin}
        storageError={profileState.storageError}
      />
    )
  }

  if (authenticatedProfileId !== profileState.profile.id) {
    return (
      <main className="grid min-h-screen place-items-center bg-[#f5f6f2] px-4 text-sm font-medium text-[#77827a]">
        Vérification de votre session…
      </main>
    )
  }

  if (profileState.profile.role === 'admin' && !isVerifiedAdmin) {
    return (
      <main className="grid min-h-screen place-items-center bg-[#f5f6f2] px-4 text-center text-sm font-medium text-[#77827a]">
        <div>
          <p>{profileState.storageError ?? 'Vérification du rôle administrateur…'}</p>
          {profileState.storageError ? (
            <button
              className="mt-3 font-semibold text-[#24845c] underline underline-offset-2"
              onClick={() => window.location.reload()}
              type="button"
            >
              Réessayer
            </button>
          ) : null}
        </div>
      </main>
    )
  }

  const adminName = `${profileState.profile.firstName} ${profileState.profile.lastName}`.trim()

  if (
    hasDriverWorkspace(profileState.profile) &&
    (profileDataLoadedId !== profileState.profile.id || !profileState.profile.vehicleType)
  ) {
    return (
      <main className="grid min-h-screen place-items-center bg-[#f5f6f2] px-4 text-center text-sm font-medium text-[#77827a]">
        <div>
          <p>{profileState.storageError ?? (profileDataLoadedId === profileState.profile.id
            ? 'Le véhicule de votre profil conducteur est manquant.'
            : 'Chargement des informations de votre profil conducteur…')}</p>
          {profileState.storageError || profileDataLoadedId === profileState.profile.id ? (
            <button
              className="mt-3 font-semibold text-[#24845c] underline underline-offset-2"
              onClick={() => window.location.reload()}
              type="button"
            >
              Réessayer
            </button>
          ) : null}
        </div>
      </main>
    )
  }

  if (isAdminDashboard) {
    return (
      <div className="min-h-screen bg-[#f5f6f2] text-[#1c2922]">
        <Header
          accountLinkRequired={accountLinkRequired}
          hasDeferredPrompt={deferredPrompt !== null}
          installError={installError}
          showInstallButton={!isAppInstalled}
          onInstall={handleInstallApp}
          onLinkAccount={handleLinkProfilePassword}
          onLogout={handleLogout}
          colorMode={colorMode}
          onColorModeChange={setColorMode}
        />
        <NetworkStatusBanner />
        <AdminViewSwitcher
          adminName={adminName}
          activeView={adminView}
          onChange={handleAdminViewChange}
        />
        <main className="mx-auto w-full max-w-[1240px] px-4 pb-10 pt-5 sm:px-6 sm:pt-8 lg:px-8">
          {profileState.storageError ? (
            <p aria-live="polite" className="mb-4 rounded-xl border border-[#f0d4cb] bg-[#fff5f1] px-3.5 py-3 text-sm text-[#a34832]">
              {profileState.storageError}
            </p>
          ) : null}
          <AdminManagementPage profile={profileState.profile} />
        </main>
      </div>
    )
  }

  if (isDriverWorkspace) {
    const subscriptionActive = driverSubscriptionActive
    const visibleDriverCourses = driverCourses.filter((course) =>
      course.clientId !== profileState.profile?.id &&
      !dismissedDriverCourseIds.includes(course.id) &&
      course.status !== 'annulee' &&
      (course.status !== 'en_attente' ||
        (subscriptionActive && course.vehicleType === driverVehicleType)),
    )
    const statusPriority: Record<CourseStatus, number> = {
      en_cours: 0,
      acceptee: 1,
      en_attente: 2,
      terminee: 3,
      annulee: 4,
      aucun_conducteur: 5,
      refusee: 6,
    }
    const orderedDriverCourses = [...visibleDriverCourses].sort((left, right) => {
      const priorityDifference = statusPriority[left.status] - statusPriority[right.status]
      if (priorityDifference !== 0) return priorityDifference
      if (left.status !== 'en_attente' || !driverPosition) return 0

      const leftPickup = getCoursePoint(left.pickupLat, left.pickupLng)
      const rightPickup = getCoursePoint(right.pickupLat, right.pickupLng)
      const leftDistance = leftPickup ? getDistanceKm(driverPosition, leftPickup) : Number.POSITIVE_INFINITY
      const rightDistance = rightPickup ? getDistanceKm(driverPosition, rightPickup) : Number.POSITIVE_INFINITY
      if (leftDistance === rightDistance) return 0
      if (leftDistance === Number.POSITIVE_INFINITY) return 1
      if (rightDistance === Number.POSITIVE_INFINITY) return -1
      return leftDistance - rightDistance
    })
    const activeDriverRoute = visibleDriverCourses.find((course) =>
      course.status === 'acceptee' || course.status === 'en_cours' || course.status === 'terminee',
    )
    const driverClientPositionStatus = driverActiveCourse
      ? formatClientPositionStatus(driverActiveCourse)
      : null
    const driverLiveMap = (
      <LiveMapTracking
        acceptedDestination={acceptedDestination ?? activeDriverRoute?.destination ?? null}
        liveCourseId={driverActiveCourse?.id ?? null}
        clientPosition={driverActiveCourse
          ? getValidGpsPoint(getCoursePoint(driverActiveCourse.clientLat, driverActiveCourse.clientLng))
          : null}
        clientPositionStatus={driverClientPositionStatus}
        driverPosition={driverActiveCourse
          ? getValidGpsPoint(driverPosition) ?? getFreshCoursePoint(
            driverActiveCourse.driverLat,
            driverActiveCourse.driverLng,
            driverActiveCourse.driverLocationUpdatedAt,
          ) ?? (courseDriverPresence?.courseId === driverActiveCourse.id
            ? courseDriverPresence.position
            : null)
          : null}
        gpsAccuracy={driverGpsAccuracy}
        gpsStatusMessage={driverGpsWarning}
        userPosition={getValidGpsPoint(driverPosition)}
        onRefreshPosition={() => gpsRefresh.current?.()}
        liveGpsActive={driverGpsActive}
        route={activeDriverRoute ? {
          from: activeDriverRoute.pickup,
          to: activeDriverRoute.destination,
          fromCoordinates: getCoursePoint(activeDriverRoute.pickupLat, activeDriverRoute.pickupLng),
          toCoordinates: getCoursePoint(activeDriverRoute.destinationLat, activeDriverRoute.destinationLng),
        } : null}
      />
    )

    return (
      <div className="min-h-screen bg-[#f5f6f2] text-[#1c2922]">
        <Header
          accountLinkRequired={accountLinkRequired}
          canUseClientWorkspace={hasClientWorkspace(profileState.profile)}
          canUseDriverWorkspace={hasDriverWorkspace(profileState.profile)}
          hasDeferredPrompt={deferredPrompt !== null}
          installError={installError}
          showInstallButton={!isAppInstalled}
          workspaceMode={profileState.profile.role === 'admin' ? undefined : activeWorkspace}
          onInstall={handleInstallApp}
          onLinkAccount={handleLinkProfilePassword}
          onLogout={handleLogout}
          onSwitchWorkspace={handleWorkspaceSwitch}
          colorMode={colorMode}
          onColorModeChange={setColorMode}
        />
        <NetworkStatusBanner hasNetworkError={!navigator.onLine || Boolean(offlineQueue.syncError)} />
        {offlineQueue.syncError ? (
          <p aria-live="polite" className="relative z-10 mx-auto max-w-[1240px] px-4 py-2 text-sm text-[#a94338]">{offlineQueue.syncError}</p>
        ) : null}
        {isVerifiedAdmin ? (
          <AdminViewSwitcher
            adminName={adminName}
            activeView={adminView}
            onChange={handleAdminViewChange}
          />
        ) : null}
        <main className="relative z-10 mx-auto w-full max-w-[1240px] px-4 pb-28 pt-5 sm:px-6 sm:pt-8 lg:px-8">
          {profileState.storageError ? (
            <p aria-live="polite" className="mb-4 rounded-xl border border-[#f0d4cb] bg-[#fff5f1] px-3.5 py-3 text-sm text-[#a34832]">
              {profileState.storageError}
            </p>
          ) : null}
          <section className="mb-5 flex flex-wrap items-end justify-between gap-3 sm:mb-7">
            <div>
              <p className="text-sm font-medium capitalize text-[#77827a]">{today}</p>
              <h1 className="mt-1 text-[1.75rem] font-semibold leading-tight tracking-[-0.045em] sm:text-4xl">
                Espace <span className="text-[#24845c]">conducteur</span>
              </h1>
              <p className="mt-2 text-sm text-[#77827a]">
                Bonjour {profileState.profile.firstName}, consultez les demandes disponibles.
              </p>
            </div>
            <div className="flex flex-col items-start gap-1">
              <button
                aria-pressed={driverOnline}
                className={`inline-flex min-h-10 items-center gap-2 rounded-full border px-4 text-sm font-bold transition disabled:cursor-wait disabled:opacity-60 ${driverOnline ? 'border-[#f0d4cf] bg-[#fff3f0] text-[#a94338]' : 'border-[#b8dfc4] bg-[#edf8f0] text-[#236844]'}`}
                disabled={isUnlockingRideAudio || (!subscriptionActive && !driverOnline)}
                onClick={() => void handleDriverOnlineToggle()}
                type="button"
              >
                {isUnlockingRideAudio
                  ? 'Activation…'
                  : driverOnline
                    ? 'Passer hors ligne'
                    : 'Passer en ligne'}
              </button>
              <button
                aria-pressed={rideAlertAudioUnlocked}
                className={`inline-flex min-h-9 items-center gap-2 rounded-full border px-3 text-xs font-semibold transition disabled:cursor-wait disabled:opacity-60 ${rideAlertAudioUnlocked ? 'border-[#b8dfc4] bg-[#edf8f0] text-[#236844] hover:bg-[#e2f3e7]' : 'border-[#e8ebe5] bg-white text-[#526057] hover:bg-[#f3f6f1]'}`}
                disabled={isUnlockingRideAudio}
                onClick={() => void handleRideAlertButton()}
                type="button"
              >
                <Volume2 aria-hidden="true" className="size-4" />
                {isUnlockingRideAudio
                  ? 'Activation du son…'
                  : rideAlertAudioUnlocked
                    ? 'Tester la sonnerie (6 s)'
                    : 'Tester et activer le son'}
              </button>
              {driverAlertError ? (
                <p aria-live="polite" className="max-w-xs text-xs text-[#a34832]" role="status">{driverAlertError}</p>
              ) : null}
            </div>
          </section>
          {!subscriptionActive && !isVerifiedAdmin ? (
            <section className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#f1dfb8] bg-[#fff9eb] p-4">
              <p className="text-sm font-bold text-[#785c26]">Payez votre abonnement pour avoir des clients</p>
              <button
                className="min-h-10 rounded-xl bg-[#24845c] px-4 text-sm font-bold text-white transition hover:bg-[#1c714d]"
                onClick={() => document.getElementById('driver-subscription-options')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
                type="button"
              >
                Voir les options Orange Money / Wave
              </button>
            </section>
          ) : null}
          {isVerifiedAdmin ? (
            <label className="mb-5 block max-w-sm">
              <span className="mb-1.5 block text-sm font-semibold text-[#35443a]">Véhicule conducteur à utiliser</span>
              <select
                className="min-h-11 w-full rounded-xl border border-[#e5e9e3] bg-white px-3.5 text-sm font-medium text-[#28372d]"
                onChange={(event) => {
                  if (event.target.value === 'moto' || event.target.value === 'taxi_voiture') {
                    setAdminVehicleType(event.target.value)
                  }
                }}
                value={adminVehicleType}
              >
                <option value="moto">Télimani · moto</option>
                <option value="taxi_voiture">Taxi · voiture</option>
              </select>
            </label>
          ) : (
            <DriverSubscriptionPanel
              isActive={subscriptionActive}
              onActivate={handleDriverSubscriptionActivation}
              profile={profileState.profile}
            />
          )}

          {activeTab === 'Course' ? (
            <section aria-label="Accueil conducteur" role="tabpanel">
              <section aria-label="Statut GPS conducteur" className="mb-5 grid gap-3 rounded-2xl border border-[#e8ebe5] bg-white p-4 sm:grid-cols-2">
                <p className="text-sm text-[#526057]">
                  GPS conducteur : <span className={`font-semibold ${driverGpsActive ? 'text-[#1c714d]' : 'text-[#a34832]'}`}>
                    {driverGpsWarning ?? (driverGpsActive ? 'Position envoyée' : 'Recherche de la position…')}
                  </span>
                </p>
                <p className="flex items-center gap-2 text-sm text-[#526057]">
                  <span className="font-medium">Mon véhicule :</span>
                  <span className="rounded-full bg-[#edf6ef] px-3 py-1 font-semibold text-[#236844]">
                    {driverVehicleType === 'taxi_voiture' ? 'Taxi · voiture' : 'Télimani · moto'}
                  </span>
                </p>
                {driverActiveCourse ? (
                  <p aria-live="polite" className="text-sm text-[#526057]">
                    {driverClientPositionStatus}
                  </p>
                ) : (
                  <p className="text-sm text-[#77827a]">Aucune course GPS active.</p>
                )}
              </section>
              {driverActiveCourse ? (
                <div className="mb-5 flex min-h-[min(48vh,420px)] flex-col overflow-hidden rounded-3xl border border-[#e1e8de] bg-white">
                  {driverLiveMap}
                </div>
              ) : null}

              <div className="space-y-4">
                {driverCoursesError ? (
                  <p aria-live="polite" className="rounded-xl border border-[#f0d4cb] bg-[#fff5f1] px-3.5 py-3 text-sm text-[#a34832]">
                    {driverCoursesError}
                  </p>
                ) : null}
                {courseDriverPresenceError ? (
                  <p aria-live="polite" className="rounded-xl border border-[#f1dfb8] bg-[#fff9eb] px-3.5 py-3 text-sm text-[#785c26]">
                    {courseDriverPresenceError}
                  </p>
                ) : null}
                {isLoadingDriverCourses && visibleDriverCourses.length === 0 ? (
                  <p className="rounded-2xl border border-[#e8ebe5] bg-white p-5 text-sm text-[#77827a]">Chargement des courses…</p>
                ) : null}
                {!isLoadingDriverCourses && visibleDriverCourses.length === 0 ? (
                  <section className="rounded-2xl border border-[#e8ebe5] bg-white p-5 text-sm text-[#77827a]">
                    <p>Aucune demande de course pour le moment.</p>
                    <button
                      className="mt-3 font-semibold text-[#24845c] underline underline-offset-2"
                      onClick={() => {
                        setIsLoadingDriverCourses(true)
                        setDriverRefreshKey((key) => key + 1)
                      }}
                      type="button"
                    >
                      Actualiser
                    </button>
                  </section>
                ) : null}
                {orderedDriverCourses.map((course) => {
                  const pickupPoint = getValidGpsPoint(getCoursePoint(course.pickupLat, course.pickupLng))
                  const currentDriverPosition = getValidGpsPoint(driverPosition)
                  const distanceKm = pickupPoint && currentDriverPosition
                    ? getDistanceKm(currentDriverPosition, pickupPoint)
                    : null
                  const acceptanceBlockedMessage = course.status !== 'en_attente'
                    ? null
                    : !subscriptionActive
                      ? 'Votre abonnement est expiré ou inactif. Activez-le pour recevoir et accepter des courses.'
                      : null

                  return (
                    <DriverRideRequest
                      key={course.id}
                      requestId={course.id}
                      driverId={profileState.profile?.id ?? ''}
                      acceptanceBlocked={Boolean(acceptanceBlockedMessage)}
                      acceptanceBlockedMessage={acceptanceBlockedMessage}
                      distanceLabel={distanceKm === null ? null : formatPickupDistance(distanceKm)}
                      queuedAction={offlineQueue.getQueuedAction(course.id)}
                      arrivedLocally={arrivedCourseIds.includes(course.id)}
                      onAction={async (action: DriverRideRequestAction) => {
                        const driverId = profileState.profile?.id
                        if (action === 'decline') {
                          if (!driverId) throw new Error('Identifiant du conducteur manquant.')
                          const updatedCourse = await declineCourse(course.id)
                          await advanceCourseBatch(course.id)
                          setDismissedDriverCourseIds((ids) => ids.includes(course.id) ? ids : [...ids, course.id])
                          setDriverCourses((currentCourses) => currentCourses.map((currentCourse) =>
                            currentCourse.id === course.id ? updatedCourse : currentCourse,
                          ))
                          return
                        }
                        if (!driverId) throw new Error('Identifiant du conducteur manquant.')
                        if (action === 'arrived') {
                          const nextArrivedIds = [...new Set([...arrivedCourseIds, course.id])]
                          setArrivedCourseIds(nextArrivedIds)
                          try {
                            window.localStorage.setItem(arrivedCourseStorageKey, JSON.stringify(nextArrivedIds))
                          } catch (error) {
                            setDriverCoursesError(error instanceof Error
                              ? `L’arrivée est signalée à l’écran, mais n’a pas pu être mémorisée : ${error.message}`
                              : 'L’arrivée est signalée à l’écran, mais n’a pas pu être mémorisée.')
                          }
                          return
                        }
                        if (action === 'accept') {
                          if (course.clientId === driverId) {
                            throw new Error('Vous ne pouvez pas accepter votre propre course.')
                          }
                          if (!driverSubscriptionActive) {
                            throw new Error('Votre abonnement est expiré ou inactif. Activez-le pour accepter cette course.')
                          }
                        }
                        if (!navigator.onLine) {
                          offlineQueue.enqueue(course.id, action)
                          return
                        }
                        const transitions = {
                          accept: ['en_attente', 'acceptee'],
                          start: ['acceptee', 'en_cours'],
                          finish: ['en_cours', 'terminee'],
                        } as const
                        const [currentStatus, nextStatus] = transitions[action]
                        try {
                          const updatedCourse = await transitionCourse(
                            course.id,
                            currentStatus,
                            nextStatus,
                            driverId,
                          )
                          setDriverCourses((currentCourses) => currentCourses.map((currentCourse) =>
                            currentCourse.id === course.id ? updatedCourse : currentCourse,
                          ))
                          if (updatedCourse.status === 'acceptee' || updatedCourse.status === 'en_cours') {
                            setAcceptedDestination(course.destination)
                          }
                        } catch (error) {
                          if (isNetworkFailure(error)) {
                            offlineQueue.enqueue(course.id, action)
                            return
                          }
                          throw error
                        }
                      }}
                      onReadyForNext={() => {
                        const completedIds = driverCourses
                          .filter((driverCourse) => driverCourse.status === 'terminee')
                          .map((driverCourse) => driverCourse.id)
                        setDismissedDriverCourseIds((ids) => [...new Set([...ids, course.id, ...completedIds])])
                        setAcceptedDestination(null)
                      }}
                      onCourseAccepted={(acceptedCourse) => {
                        setDriverCourses((currentCourses) => currentCourses.map((currentCourse) =>
                          currentCourse.id === acceptedCourse.id ? acceptedCourse : currentCourse,
                        ))
                        setAcceptedDestination(acceptedCourse.destination)
                      }}
                      request={course}
                      status={course.status}
                    />
                  )
                })}
              </div>

            </section>
          ) : activeTab === 'Historique' ? (
            <CourseHistoryPanel
              courses={driverCourses.filter((course) => course.status === 'terminee' || course.status === 'annulee')}
              error={driverCoursesError}
              loading={isLoadingDriverCourses}
            />
          ) : activeTab === 'Parrainage' ? (
            <ReferralProgramCard
              initialMessage={referralMessage}
              onApplyCode={handleApplyReferralCode}
              profile={profileState.profile}
            />
          ) : activeTab === 'Profil' ? (
            <ProfilePanel
              isTestingRideAlert={isUnlockingRideAudio}
              onTestRideAlert={() => void handleRideAlertButton()}
              profile={profileState.profile}
              rideAlertError={driverAlertError}
            />
          ) : (
            <section aria-label="Carte GPS conducteur" className="flex min-h-[calc(100dvh-220px)] flex-col" role="tabpanel">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-semibold text-[#1c2922]">GPS Map</h2>
                {driverActiveCourse ? (
                  <p aria-live="polite" className="rounded-full border border-[#d6e7d8] bg-white px-3 py-1.5 text-xs font-semibold text-[#236844]">
                    {driverClientPositionStatus}
                  </p>
                ) : (
                  <p className="rounded-full border border-[#e8ebe5] bg-white px-3 py-1.5 text-xs text-[#77827a]">
                    GPS conducteur · {driverGpsWarning ?? (driverGpsActive ? 'actif' : 'en attente')}
                  </p>
                )}
              </div>
              {driverCoursesError ? (
                <p aria-live="polite" className="mb-3 rounded-xl border border-[#f0d4cb] bg-[#fff5f1] px-3.5 py-3 text-sm text-[#a34832]">
                  {driverCoursesError}
                </p>
              ) : null}
              <div className="flex min-h-[calc(100dvh-270px)] flex-1 flex-col sm:min-h-[620px]">
                {driverLiveMap}
              </div>
            </section>
          )}
        </main>
        <BottomNav activeTab={activeTab} onChange={setActiveTab} workspace="driver" />
      </div>
    )
  }

  const clientGpsStatusText = clientGpsWarning ?? (
    getValidGpsPoint(clientPosition)
      ? clientGpsActive
        ? `GPS actif · précision ±${Math.round(clientGpsAccuracy ?? 0)} m`
        : 'Position GPS réelle reçue'
      : 'GPS en cours d’acquisition…'
  )
  const clientProximityStatus = nearbySearch.radiusKm === null
    ? clientGpsStatusText
    : nearbySearch.isSearching
      ? `Recherche de conducteurs à proximité (dans un rayon de ${nearbySearch.radiusKm} km)…`
      : `${nearbySearch.driverCount} conducteur${nearbySearch.driverCount === 1 ? '' : 's'} à proximité · rayon de ${nearbySearch.radiusKm} km`
  const clientLiveMap = (
    <MapBackground
      acceptedDestination={acceptedDestination}
      userPosition={getValidGpsPoint(clientPosition)}
      gpsStatusMessage={clientGpsStatusText}
      gpsAccuracy={clientGpsAccuracy}
      onRefreshPosition={() => gpsRefresh.current?.()}
      liveCourseId={clientActiveCourse?.id ?? null}
      clientPosition={clientActiveCourse
        ? getValidGpsPoint(clientPosition) ?? getValidGpsPoint(
          getCoursePoint(clientActiveCourse.clientLat, clientActiveCourse.clientLng),
        )
        : null}
      clientPositionStatus={clientActiveCourse
        ? formatClientPositionStatus(clientActiveCourse)
        : null}
      driverPosition={clientActiveCourse
        ? getFreshCoursePoint(
          clientActiveCourse.driverLat,
          clientActiveCourse.driverLng,
          clientActiveCourse.driverLocationUpdatedAt,
        ) ??
          (courseDriverPresence?.courseId === clientActiveCourse.id
            ? courseDriverPresence.position
            : getNearbyDriverPoint(nearbyDrivers, clientActiveCourse.driverId))
        : null}
      liveGpsActive={clientGpsActive}
      nearbyDrivers={nearbyDrivers
        .filter((driver) => driver.driverId !== clientCourse?.driverId)
        .map((driver) => ({
          ...driver,
          distanceLabel: formatDriverDistance(driver.distanceKm),
        }))}
      route={clientCourse ? {
        from: clientCourse.pickup,
        to: clientCourse.destination,
        fromCoordinates: getCoursePoint(clientCourse.pickupLat, clientCourse.pickupLng),
        toCoordinates: getCoursePoint(clientCourse.destinationLat, clientCourse.destinationLng),
      } : routePreview}
    />
  )

  return (
    <div className="min-h-screen bg-[#f5f6f2] text-[#1c2922]">
      <Header
        accountLinkRequired={accountLinkRequired}
        canUseClientWorkspace={hasClientWorkspace(profileState.profile)}
        canUseDriverWorkspace={hasDriverWorkspace(profileState.profile)}
        hasDeferredPrompt={deferredPrompt !== null}
        installError={installError}
        showInstallButton={!isAppInstalled}
        workspaceMode={profileState.profile.role === 'admin' ? undefined : activeWorkspace}
        onInstall={handleInstallApp}
        onLinkAccount={handleLinkProfilePassword}
        onLogout={handleLogout}
        onSwitchWorkspace={handleWorkspaceSwitch}
        colorMode={colorMode}
        onColorModeChange={setColorMode}
      />
      <NetworkStatusBanner hasNetworkError={!navigator.onLine || Boolean(offlineQueue.syncError)} />
      {offlineQueue.syncError ? (
        <p aria-live="polite" className="relative z-10 mx-auto max-w-[1240px] px-4 py-2 text-sm text-[#a94338]">{offlineQueue.syncError}</p>
      ) : null}
      {activeTab === 'Course' ? clientLiveMap : null}
      {isVerifiedAdmin ? (
        <AdminViewSwitcher
          adminName={adminName}
          activeView={adminView}
          onChange={handleAdminViewChange}
        />
      ) : null}
      {clientNotification ? (
        <section
          aria-live="assertive"
          className={`mx-auto mt-4 flex w-[calc(100%-2rem)] max-w-[1240px] items-start gap-3 rounded-2xl border px-4 py-4 shadow-lg sm:px-5 ${
            clientNotification.kind === 'accepted'
              ? 'border-[#a9d8b8] bg-[#e7f7ec] text-[#185d37]'
              : 'border-[#f2c38f] bg-[#fff3e4] text-[#8a4517]'
          }`}
          role="status"
        >
          <div className="min-w-0 flex-1">
            <p className="font-bold">{clientNotification.message}</p>
            {clientNotification.driverName || clientNotification.driverPhone ? (
              <p className="mt-1 text-sm">
                Conducteur : {clientNotification.driverName || 'Nom indisponible'}
                {clientNotification.driverPhone ? <> · <a className="font-semibold underline" href={`tel:${clientNotification.driverPhone}`}>{clientNotification.driverPhone}</a></> : null}
              </p>
            ) : null}
          </div>
          <button
            aria-label="Fermer la notification"
            className="shrink-0 rounded px-2 py-1 text-lg font-bold leading-none opacity-75 hover:opacity-100"
            onClick={() => setClientNotification(null)}
            type="button"
          >
            ×
          </button>
        </section>
      ) : null}

      <main className="relative z-10 mx-auto w-full max-w-[1240px] px-4 pb-28 pt-5 sm:px-6 sm:pt-8 lg:px-8 lg:pb-12">
        {profileState.storageError ? (
          <p aria-live="polite" className="mb-4 rounded-xl border border-[#f0d4cb] bg-[#fff5f1] px-3.5 py-3 text-sm text-[#a34832]">
            {profileState.storageError}
          </p>
        ) : null}
        {activeTab === 'Historique' ? (
          <>
          <CourseHistoryPanel courses={clientHistory} error={clientHistoryError} loading={isLoadingClientHistory} />
          </>
        ) : activeTab === 'Parrainage' ? (
          <ReferralProgramCard
            initialMessage={referralMessage}
            onApplyCode={handleApplyReferralCode}
            profile={profileState.profile}
          />
        ) : activeTab === 'Profil' ? (
          <ProfilePanel profile={profileState.profile} />
        ) : (
          <>
            <section className="mb-5 flex flex-col justify-between gap-4 sm:mb-7 sm:flex-row sm:items-end">
              <div>
                <p className="text-sm font-medium capitalize text-[#77827a]">{today}</p>
                <h1 className="mt-1 text-[1.75rem] font-semibold leading-tight tracking-[-0.045em] sm:text-4xl">
                  Bonjour {profileState.profile.firstName}, comment <span className="text-[#24845c]">on vous emmène&nbsp;?</span>
                </h1>
              </div>
              <div className="flex w-fit items-center gap-2 rounded-full border border-[#e7eae4] bg-white px-3.5 py-2 text-sm font-medium text-[#526057] shadow-sm">
                <span className={`size-2.5 rounded-full ${nearbySearch.isSearching || !clientPosition ? 'bg-[#d89b3c]' : 'bg-[#47a775]'}`} />
                {clientGpsWarning ?? clientProximityStatus}
              </div>
            </section>

            <div className="fixed inset-x-0 bottom-[calc(72px+env(safe-area-inset-bottom))] z-10 mx-auto max-h-[78dvh] w-full max-w-[760px] space-y-4 overflow-y-auto px-3 sm:static sm:mt-[calc(100dvh-540px)] sm:max-h-none sm:overflow-visible sm:px-0">
              {isRestoringClientCourse || !profileState.profile.id ? (
                <p className="rounded-2xl border border-[#e8ebe5] bg-white p-5 text-sm text-[#77827a]">Vérification de votre course…</p>
              ) : clientCourse ? (
                <>
                  <ClientRideTracking
                    course={clientCourse}
                    error={clientCourseError ?? nearbyDriversError}
                    nearbySearch={nearbySearch}
                    onCancel={handleCancelClientCourse}
                    onNewRide={handleNewClientRide}
                  />
                  <PriceNegotiationChat
                    courseId={clientCourse.id}
                    courseStatus={clientCourse.status}
                    initialPrice={clientCourse.priceFcfa}
                    role="client"
                    userId={profileState.profile.id}
                    onCourseAccepted={setClientCourse}
                  />
                </>
              ) : (
                <>
                  {clientCourseError ? (
                    <p aria-live="polite" className="rounded-xl border border-[#f0d4cb] bg-[#fff5f1] px-3.5 py-3 text-sm text-[#a34832]">
                      {clientCourseError}
                    </p>
                  ) : null}
                  <RideForm
                    onSubmit={handleCreateCourse}
                    onRoutePreview={setRoutePreview}
                    quickFill={null}
                    pickupPosition={getValidGpsPoint(clientPosition)}
                    sheetCollapsed={isRideSheetCollapsed}
                    onToggleSheet={() => setIsRideSheetCollapsed((collapsed) => !collapsed)}
                    vehicleType={clientVehicleType}
                    onVehicleTypeChange={setClientVehicleType}
                  />
                </>
              )}
            </div>

          </>
        )}
      </main>

      <BottomNav activeTab={activeTab} onChange={setActiveTab} workspace="client" />
    </div>
  )
}

export default App
