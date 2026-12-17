export type RideRoute = {
  from: string
  to: string
  vehicleType: VehicleType
  fromCoordinates?: [number, number] | null
  toCoordinates?: [number, number] | null
  scheduled: boolean
  priceFcfa: number
}

export type VehicleType = 'moto' | 'taxi_voiture'

export type SavedRoute = Pick<RideRoute, 'from' | 'to'>

export type CourseStatus =
  | 'en_attente'
  | 'acceptee'
  | 'en_cours'
  | 'terminee'
  | 'annulee'
  | 'aucun_conducteur'
  | 'refusee'

export type UserRole = 'client' | 'driver' | 'admin'

export type UserProfile = {
  id?: string
  firstName: string
  lastName: string
  phone: string
  role: UserRole
  est_client?: boolean
  est_conducteur?: boolean
  vehicleType: VehicleType | null
  parrainePar?: string
  abonnementExpireLe?: string | null
  codeParrainage?: string | null
  referral_code?: string | null
  referred_by?: string | null
  referral_bonus_days?: number
  subscription_status?: 'active' | 'inactive' | 'expired'
  subscription_expires_at?: string | null
  last_payment_provider?: 'orange_money' | 'wave' | null
}
