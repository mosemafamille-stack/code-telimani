import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
}

const amount = 2000
const currency = 'XOF'
const description = 'Abonnement mensuel Code Telimani (30 jours) - 2000 FCFA'
const transactionCharacters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders })
}

function createTransactionId(): string {
  const suffix = Array.from(crypto.getRandomValues(new Uint8Array(10)))
    .map((value) => transactionCharacters[value % transactionCharacters.length])
    .join('')
  return `TLM${Date.now()}${suffix}`
}

function readPaymentUrl(value: unknown): string | null {
  if (typeof value !== 'object' || value === null || !('data' in value)) return null
  const data = value.data
  if (typeof data !== 'object' || data === null || !('payment_url' in data)) return null
  if (typeof data.payment_url !== 'string') return null

  try {
    const url = new URL(data.payment_url)
    return url.protocol === 'https:' &&
      (url.hostname === 'cinetpay.com' || url.hostname.endsWith('.cinetpay.com'))
      ? url.toString()
      : null
  } catch {
    return null
  }
}

Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }
  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Méthode non autorisée.' }, 405)
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    const cinetPayApiKey = Deno.env.get('CINETPAY_API_KEY')
    const cinetPaySiteId = Deno.env.get('CINETPAY_SITE_ID')
    const returnUrl = Deno.env.get('APP_RETURN_URL')
    const authorization = request.headers.get('Authorization')

    if (!supabaseUrl || !anonKey || !serviceRoleKey || !cinetPayApiKey || !cinetPaySiteId || !returnUrl) {
      console.error('create-payment is missing required server configuration.')
      return jsonResponse({ error: 'Le service de paiement est momentanément indisponible.' }, 500)
    }
    if (!authorization?.startsWith('Bearer ')) {
      return jsonResponse({ error: 'Connexion requise pour payer un abonnement.' }, 401)
    }

    const authClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { autoRefreshToken: false, persistSession: false },
    })
    const { data: userData, error: authError } = await authClient.auth.getUser()
    if (authError || !userData.user) {
      return jsonResponse({ error: 'La session utilisateur est invalide.' }, 401)
    }

    const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    })
    const { data: profile, error: profileError } = await serviceClient
      .from('profiles')
      .select('id, role, full_name, phone_number')
      .eq('id', userData.user.id)
      .maybeSingle()
    if (profileError) {
      console.error('create-payment could not read the authenticated profile.')
      return jsonResponse({ error: 'Le profil conducteur n’a pas pu être vérifié.' }, 500)
    }
    if (!profile || (profile.role !== 'driver' && profile.role !== 'conducteur')) {
      return jsonResponse({ error: 'Le paiement d’abonnement est réservé aux conducteurs.' }, 403)
    }

    const transactionId = createTransactionId()
    const { error: insertError } = await serviceClient.from('payments').insert({
      user_id: profile.id,
      transaction_id: transactionId,
      amount,
      currency,
      status: 'pending',
    })
    if (insertError) {
      console.error('create-payment could not create a pending payment record.')
      return jsonResponse({ error: 'La demande de paiement n’a pas pu être enregistrée.' }, 500)
    }

    const notifyUrl = `${supabaseUrl.replace(/\/$/, '')}/functions/v1/payment-webhook`
    let checkoutResponse: Response
    try {
      checkoutResponse = await fetch('https://api-checkout.cinetpay.com/v2/payment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          apikey: cinetPayApiKey,
          site_id: cinetPaySiteId,
          transaction_id: transactionId,
          amount,
          currency,
          description,
          channels: 'MOBILE_MONEY',
          notify_url: notifyUrl,
          return_url: returnUrl,
          customer_id: profile.id,
          customer_name: profile.full_name,
          customer_phone_number: profile.phone_number,
          customer_email: userData.user.email ?? '',
          customer_country: 'ML',
          lang: 'fr',
        }),
      })
    } catch (error) {
      console.error('create-payment could not reach CinetPay.', error)
      return jsonResponse({ error: 'CinetPay est momentanément injoignable. Réessayez dans quelques instants.' }, 502)
    }

    let checkoutPayload: unknown
    try {
      checkoutPayload = await checkoutResponse.json()
    } catch {
      checkoutPayload = null
    }
    const paymentUrl = readPaymentUrl(checkoutPayload)
    if (!checkoutResponse.ok || !paymentUrl) {
      const { error: updateError } = await serviceClient
        .from('payments')
        .update({ status: 'failed', updated_at: new Date().toISOString() })
        .eq('transaction_id', transactionId)
        .eq('status', 'pending')
      if (updateError) {
        console.error('create-payment could not mark a rejected payment as failed.')
      }
      console.error('CinetPay rejected or returned an invalid checkout response.', checkoutResponse.status)
      return jsonResponse({ error: 'CinetPay n’a pas pu créer le lien de paiement.' }, 502)
    }

    return jsonResponse({ payment_url: paymentUrl, transaction_id: transactionId }, 200)
  } catch (error) {
    console.error('Unexpected create-payment error.', error)
    return jsonResponse({ error: 'Une erreur inattendue a empêché la création du paiement.' }, 500)
  }
})
