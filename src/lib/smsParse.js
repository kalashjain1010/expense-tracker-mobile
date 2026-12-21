/**
 * Parse Indian bank / UPI debit SMS into structured fields.
 * Credits, OTPs, promos, requests, reminders, failed txns and unknown templates return null.
 */

const SENDER_HINT =
  /(?:HDFC|SBI|ICICI|AXIS|KOTAK|YESB|IDFC|PNB|BOB|UNION|INDUS|FEDERAL|CANARA|PHONEPE|GPAY|GOOGLEPAY|PAYTM|BHIM|AIRTEL|JIO|AMEX|SCB|HSBC|CITI|RBL|AU BANK|SLICE|CRED)/i

const OTP_HINT = /\b(?:otp|one[\s-]?time password|verification code)\b/i

// Past-tense "money left the account" wording; outranks OTP / credit words found in footers.
const STRONG_DEBIT =
  /\b(?:debited|spent|withdrawn|deducted)\b|\bsent\s+(?:rs\.?|inr|₹)|\bpaid\s+(?:rs\.?|inr|₹|to\b)|\bdr\b\.?\s+from\b/i

const DEBIT_VERB =
  /\b(?:debited|spent|paid|sent|purchased?|withdrawn|withdrawal|deducted|transferred)\b|\bdr\b/i

const CREDIT_HINT =
  /\b(?:credited|received|deposited|refund(?:ed)?|cashback|added to)\b|\bcr\b/i

const NOT_A_TRANSACTION =
  /\b(?:has requested|requested (?:money|payment)|collect request|will be (?:debited|deducted|charged)|is due|due (?:on|date|by)|payment due|min(?:imum)? (?:amount )?due|reminder|failed|declined|unsuccessful|reversed|could not be processed)\b/i

// Helpline / "not you?" tails carry phone numbers and "to <number>" that pollute merchant/ref.
const FOOTER =
  /\b(?:not you|not u|if not (?:done )?by you|if not you|if not u|not done by you|sms block|to block|call \d|call us|report fraud|for dispute|never share|do not share)\b/i

const AMOUNT_NUM = '([0-9]+(?:,[0-9]{2,3})*(?:\\.[0-9]{1,2})?)'
const CURRENCY_AMOUNT = new RegExp(`(?:INR|Rs\\.?|₹)\\s*${AMOUNT_NUM}`, 'gi')
const KEYWORD_AMOUNT = new RegExp(
  `\\b(?:debited|spent|paid|sent|withdrawn|deducted|transferred)\\s+(?:by|for|of|with)?\\s*(?:INR|Rs\\.?|₹)?\\s*${AMOUNT_NUM}`,
  'i',
)
const BALANCE_CONTEXT = /(?:bal(?:ance)?|avl|available|limit)[^0-9]{0,24}$/i

const REF_PATTERNS = [
  /\bUPI\/P2[AM]\/([0-9]{6,})\//i,
  /\b(?:UPI\s*)?(?:Ref(?:erence)?(?:\s*No)?|RRN|UTR|Txn(?:\s*(?:ID|No))?)\b\.?[\s:#-]*([A-Za-z0-9]{6,})/i,
  /\bUPI[:\s]+([0-9]{9,})/i,
  /\b([0-9]{12,})\b/,
]

const MERCHANT_STOP =
  '(?=\\s+(?:on|ref|refno|upi|via|using|from|avl|bal|for|with|thru|through|dt|date|txn|is|has|was|by|and)\\b|[.,;:(](?:\\s|$)|\\s*\\n|\\s*$)'
const MERCHANT_TO = new RegExp(`\\b(?:paid to|to|at|towards)\\s+(?:VPA\\s+)?([^\\n]{2,40}?)${MERCHANT_STOP}`, 'i')

export function looksLikeBankOrUpiSender(address = '') {
  return SENDER_HINT.test(String(address))
}

function coreText(text) {
  const m = FOOTER.exec(text)
  return m && m.index > 0 ? text.slice(0, m.index) : text
}

function toAmount(raw) {
  const n = Number(String(raw).replace(/,/g, ''))
  return Number.isFinite(n) && n > 0 ? n : 0
}

function extractAmount(text) {
  const candidates = [...text.matchAll(CURRENCY_AMOUNT)]
  const spend = candidates.find(
    (m) => !BALANCE_CONTEXT.test(text.slice(Math.max(0, m.index - 32), m.index)),
  )
  if (spend) return toAmount(spend[1])
  const kw = text.match(KEYWORD_AMOUNT)
  if (kw) return toAmount(kw[1])
  if (candidates.length) return toAmount(candidates[0][1])
  const bare = text.match(/\b([0-9]{1,3}(?:,[0-9]{2,3})+(?:\.[0-9]+)?)\b/)
  return bare ? toAmount(bare[1]) : 0
}

function extractRef(text) {
  for (const re of REF_PATTERNS) {
    const m = text.match(re)
    if (m && /[0-9]/.test(m[1])) return m[1]
  }
  return ''
}

function cleanMerchant(s) {
  return String(s || '')
    .replace(/^VPA\s+/i, '')
    .replace(/[\s.,;:-]+$/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 48)
}

function extractMerchant(text) {
  const axis = text.match(/\bUPI\/P2[AM]\/[0-9]+\/([^\n/]{2,40})/i)
  if (axis) return cleanMerchant(axis[1])
  const icici = text.match(/;\s*([^\n;]{2,40}?)\s+credited\b/i)
  if (icici) return cleanMerchant(icici[1])
  const to = text.match(MERCHANT_TO)
  if (to) return cleanMerchant(to[1])
  const vpa = text.match(/\b([a-zA-Z0-9.\-_]{2,}@[a-zA-Z]{2,})\b/)
  return vpa ? cleanMerchant(vpa[1]) : ''
}

export function parseDebitSms({ id, address, body, date }) {
  const text = String(body || '')
  if (!text.trim()) return null

  const strongDebit = STRONG_DEBIT.test(text)
  if (OTP_HINT.test(text) && !strongDebit) return null
  if (NOT_A_TRANSACTION.test(text)) return null
  if (CREDIT_HINT.test(text) && !strongDebit) return null
  if (!DEBIT_VERB.test(text)) return null

  const core = coreText(text)
  const amount = extractAmount(core) || extractAmount(text)
  if (!amount) return null

  const upiRef = extractRef(core)
  const merchant = extractMerchant(core)

  const ts = Number(date) || Date.now()
  const d = new Date(ts)
  const yyyy = d.getFullYear()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')

  const dedupeKey = upiRef
    ? `ref:${upiRef}`
    : `h:${address}|${yyyy}-${mm}-${dd}|${amount}|${text.slice(0, 40)}`

  return {
    smsId: String(id || ''),
    address: String(address || ''),
    body: text,
    amount,
    merchant,
    upiRef,
    date: `${yyyy}-${mm}-${dd}`,
    dateMs: ts,
    dedupeKey,
    rawPreview: text.slice(0, 160),
  }
}

export function filterAndParseMessages(messages = []) {
  const out = []
  const seen = new Set()
  for (const msg of messages) {
    const parsed = parseDebitSms(msg)
    if (!parsed) continue
    if (seen.has(parsed.dedupeKey)) continue
    seen.add(parsed.dedupeKey)
    out.push(parsed)
  }
  return out
}
