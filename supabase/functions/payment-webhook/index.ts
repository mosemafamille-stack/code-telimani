import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

type JsonRecord = Record<string, unknown>

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function getString(record: JsonRecord, ...keys: string[]): string | null {
  for (const key of keys) {
    const value = record[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
    if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  }
  return null
}

async function readWebhookPayload(request: Request): Promise<JsonRecord> {
  const body = await request.text()
  const contentType = request.headers.get('Content-Type') ?? ''

  if (contentType.includes('application/json')) {
    const parsed: unknown = JSON.parse(body)
    if (!isRecord(parsed)) throw new Error('Webhook body is not an object.')
    return parsed
  }

  if (contentType.includes('application/x-www-form-urlencoded') || body.includes('=')) {
    return Object.fromEntries(new URLSearchParams(body).entries())
  }

  const parsed: unknown = JSON.parse(body)
  if (!isRecord(parsed)) throw new Error('Webhook body is not an object.')
  return parsed
}

function readVerifiedData(value: unknown): JsonRecord | null {
  if (!isRecord(value) || !isRecord(value.data)) return null
  return value.data
}

function okResponse(): Response {
  return new Response('OK', { status: 200, headers: { 'Content-Type': 'text/plain' } })
}

Deno.serve(async (request: Request): Promise<Response> => {
  try {
    const webhook = await readWebhookPayload(request)
    const transactionId = getString(
      webhook,
      'transaction_id',
      'transactionId',
      'transaction_ref',
      'cpm_trans_id',
      'cpm_transaction_id',
    )
    if (!transactionId) {
      console.error('CinetPay webhook did not include a transaction reference.')
      return okResponse()
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    const cinetPayApiKey = Deno.env.get('CINETPAY_API_KEY')
    const cinetPaySiteId = Deno.env.get('CINETPAY_SITE_ID')
    if (!supabaseUrl || !serviceRoleKey || !cinetPayApiKey || !cinetPaySiteId) {
      console.error('payment-webhook is missing required server configuration.')
      return okResponse()
    }

    const webhookSiteId = getString(webhook, 'site_id', 'cpm_site_id')
    if (webhookSiteId && webhookSiteId !== cinetPaySiteId) {
      console.warn('CinetPay webhook site ID did not match the configured site.')
      return okResponse()
    }

    const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    })
    const { data: payment, error: paymentError } = await serviceClient
      .from('payments')
      .select('transaction_id, amount, currency, status')
      .eq('transaction_id', transactionId)
      .maybeSingle()
    if (paymentError) {
      console.error('payment-webhook could not read its payment record.')
      return okResponse()
    }
    if (!payment || payment.amount !== 2000 || payment.currency !== 'XOF') {
      console.warn('CinetPay webhook did not match a valid application payment.', transactionId)
      return okResponse()
    }
    if (payment.status !== 'pending') {
      return okResponse()
    }

    const verificationResponse = await fetch('https://api-checkout.cinetpay.com/v2/payment/check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        apikey: cinetPayApiKey,
        site_id: cinetPaySiteId,
        transaction_id: transactionId,
      }),
    })
    if (!verificationResponse.ok) {
      console.error('CinetPay payment verification returned an HTTP error.', verificationResponse.status)
      return okResponse()
    }

    let verificationPayload: unknown
    try {
      verificationPayload = await verificationResponse.json()
    } catch {
      console.error('CinetPay payment verification returned invalid JSON.')
      return okResponse()
    }

    const verifiedData = readVerifiedData(verificationPayload)
    if (!verifiedData) {
      console.error('CinetPay payment verification response is missing payment data.')
      return okResponse()
    }

    const verifiedTransactionId = getString(verifiedData, 'transaction_id', 'transactionId')
    const status = getString(verifiedData, 'status')
    const verifiedAmount = Number(verifiedData.amount)
    const verifiedCurrency = getString(verifiedData, 'currency')
    if (
      status !== 'ACCEPTED' ||
      verifiedAmount !== 2000 ||
      (verifiedCurrency !== null && verifiedCurrency !== 'XOF') ||
      (verifiedTransactionId !== null && verifiedTransactionId !== transactionId)
    ) {
      console.warn('CinetPay webhook was not accepted after server-side verification.', transactionId)
      return okResponse()
    }

    const paymentMethod = getString(
      verifiedData,
      'payment_method',
      'paymentMethod',
    ) ?? getString(webhook, 'payment_method', 'paymentMethod', 'cpm_payment_method') ?? 'MOBILE_MONEY'
    const { error } = await serviceClient.rpc('activate_driver_subscription', {
      p_transaction_ref: transactionId,
      p_payment_method: paymentMethod,
      p_raw_webhook: webhook,
    })
    if (error) {
      console.error('The verified CinetPay transaction could not activate the subscription.', transactionId, error.message)
    }
  } catch (error) {
    console.error('Unexpected payment-webhook error.', error)
  }

  return okResponse()
})
