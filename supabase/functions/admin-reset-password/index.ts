import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function respond(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json',
      'Referrer-Policy': 'no-referrer',
    },
  })
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }
  if (request.method !== 'POST') {
    return respond(405, { error: 'Méthode non autorisée.' })
  }

  const authorization = request.headers.get('Authorization')
  const accessToken = authorization?.match(/^Bearer\s+(.+)$/i)?.[1]
  if (!accessToken) {
    return respond(401, { error: 'Une session administrateur est requise.' })
  }

  let targetProfileId: unknown
  try {
    const body: unknown = await request.json()
    if (typeof body !== 'object' || body === null || !('profile_id' in body)) {
      return respond(400, { error: 'Identifiant de profil manquant.' })
    }
    targetProfileId = body.profile_id
  } catch {
    return respond(400, { error: 'La requête JSON est invalide.' })
  }
  if (typeof targetProfileId !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(targetProfileId)) {
    return respond(400, { error: 'Identifiant de profil invalide.' })
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return respond(500, { error: 'La fonction de réinitialisation n’est pas configurée.' })
  }

  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { data: authData, error: authError } = await authClient.auth.getUser(accessToken)
  if (authError || !authData.user) {
    return respond(401, { error: 'La session administrateur est invalide ou expirée.' })
  }

  const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { data: adminProfile, error: adminError } = await serviceClient
    .from('profiles')
    .select('role')
    .eq('id', authData.user.id)
    .maybeSingle()
  if (adminError) {
    return respond(500, { error: 'La vérification du rôle administrateur a échoué.' })
  }
  if (adminProfile?.role !== 'admin') {
    return respond(403, { error: 'Seuls les administrateurs peuvent réinitialiser un mot de passe.' })
  }

  const { data: targetProfile, error: targetError } = await serviceClient
    .from('profiles')
    .select('full_name, phone_number')
    .eq('id', targetProfileId)
    .maybeSingle()
  if (targetError) {
    return respond(500, { error: 'La récupération du profil cible a échoué.' })
  }
  if (!targetProfile) {
    return respond(404, { error: 'Profil utilisateur introuvable.' })
  }
  if (typeof targetProfile.phone_number !== 'string' ||
    !/^\+223\d{8}$/.test(targetProfile.phone_number)) {
    return respond(422, { error: 'Le profil ne possède pas de numéro WhatsApp malien valide.' })
  }

  const temporaryPassword = `Tlm-${crypto.randomUUID()}-A7!`
  const { error: updateError } = await serviceClient.auth.admin.updateUserById(
    targetProfileId,
    { password: temporaryPassword },
  )
  if (updateError) {
    return respond(500, { error: `La réinitialisation du mot de passe a échoué : ${updateError.message}` })
  }

  return respond(200, {
    success: true,
    full_name: typeof targetProfile.full_name === 'string' ? targetProfile.full_name : '',
    phone_number: targetProfile.phone_number,
    temporary_password: temporaryPassword,
  })
})
