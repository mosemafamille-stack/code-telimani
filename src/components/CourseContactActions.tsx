import { MessageCircle, Phone } from 'lucide-react'

export function normalizeMaliPhone(phone: string): { tel: string; whatsapp: string } | null {
  let digits = phone.replace(/\D/g, '')
  if (digits.startsWith('00')) digits = digits.slice(2)
  if (digits.startsWith('223')) digits = digits.slice(3)
  if (!/^\d{8}$/.test(digits)) return null
  const maliPhone = `223${digits}`
  return { tel: `+${maliPhone}`, whatsapp: maliPhone }
}

export function CourseContactActions({ phone, role }: { phone: string; role: 'client' | 'driver' }) {
  const normalized = normalizeMaliPhone(phone)
  if (!normalized) return <p className="text-sm text-[#a94338]">Numéro de téléphone malien indisponible.</p>
  const message = role === 'client'
    ? 'Bonjour, je suis votre client Code Télimani'
    : 'Bonjour, je suis votre chauffeur Code Télimani'

  return (
    <div className="grid grid-cols-2 gap-2">
      <a className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#23834f] px-3 text-sm font-bold text-white" href={`tel:${normalized.tel}`}>
        <Phone aria-hidden="true" className="size-4" />
        Appeler
      </a>
      <a
        className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#168c54] px-3 text-sm font-bold text-white"
        href={`https://wa.me/${normalized.whatsapp}?text=${encodeURIComponent(message)}`}
        rel="noreferrer"
        target="_blank"
      >
        <MessageCircle aria-hidden="true" className="size-4" />
        WhatsApp
      </a>
    </div>
  )
}
