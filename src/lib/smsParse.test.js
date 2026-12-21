const test = require('node:test')
const assert = require('node:assert/strict')

const DATE = Date.UTC(2026, 9, 5, 12, 0, 0)

async function parse(address, body) {
  const { parseDebitSms } = await import('./smsParse.js')
  return parseDebitSms({ id: '1', address, body, date: DATE })
}

// smsParse.js is ESM-style export — duplicate minimal checks via dynamic import in async test
test('parses PhonePe-style debit', async () => {
  const { parseDebitSms } = await import('./smsParse.js')
  const p = parseDebitSms({
    id: '1',
    address: 'AX-PHONEPE',
    body: 'Rs.250.00 debited from a/c XX1234 to SWIGGY on 05-10-26 UPI Ref 123456789012. Not you? Call 1800',
    date: Date.UTC(2026, 9, 5, 12, 0, 0),
  })
  assert.ok(p)
  assert.equal(p.amount, 250)
  assert.match(p.merchant.toLowerCase(), /swiggy/)
  assert.equal(p.date, '2026-10-05')
})

test('skips OTP', async () => {
  const { parseDebitSms } = await import('./smsParse.js')
  const p = parseDebitSms({
    id: '2',
    address: 'HDFCBK',
    body: 'Your OTP is 123456. Do not share with anyone.',
    date: Date.now(),
  })
  assert.equal(p, null)
})

test('dedupes by ref', async () => {
  const { filterAndParseMessages } = await import('./smsParse.js')
  const msgs = [
    {
      id: '1',
      address: 'HDFCBK',
      body: 'INR 100 debited UPI Ref ABCDEF123456 to MERCHANT',
      date: Date.now(),
    },
    {
      id: '2',
      address: 'HDFCBK',
      body: 'INR 100 debited UPI Ref ABCDEF123456 to MERCHANT',
      date: Date.now(),
    },
  ]
  const out = filterAndParseMessages(msgs)
  assert.equal(out.length, 1)
})

test('HDFC UPI "Sent" multiline', async () => {
  const p = await parse(
    'VM-HDFCBK',
    'Sent Rs.1,250.50\nFrom HDFC Bank A/C *1234\nTo SWIGGY LIMITED\nOn 05/10/26\nRef 612345678901\nNot You?\nCall 18002586161/SMS BLOCK UPI to 7308080808',
  )
  assert.ok(p)
  assert.equal(p.amount, 1250.5)
  assert.equal(p.merchant, 'SWIGGY LIMITED')
  assert.equal(p.upiRef, '612345678901')
})

test('HDFC card spend', async () => {
  const p = await parse(
    'AD-HDFCBK',
    'Spent Rs.499 On HDFC Bank Card 1234 At AMAZON PAY On 2026-10-05:12:00:00 Bal Rs.10000.00 Not You? To Block+Reissue Call 18002586161',
  )
  assert.ok(p)
  assert.equal(p.amount, 499)
  assert.equal(p.merchant, 'AMAZON PAY')
})

test('ICICI debit: merchant from "; X credited", not footer number', async () => {
  const p = await parse(
    'JD-ICICIB',
    'ICICI Bank Acct XX123 debited for Rs 250.00 on 05-Oct-26; ZOMATO LTD credited. UPI:612345678901. Call 18002662 for dispute. SMS BLOCK 123 to 9215676766.',
  )
  assert.ok(p)
  assert.equal(p.amount, 250)
  assert.equal(p.merchant, 'ZOMATO LTD')
  assert.equal(p.upiRef, '612345678901')
})

test('SBI UPI debit without Rs/INR prefix', async () => {
  const p = await parse(
    'BZ-SBIUPI',
    'Dear UPI user A/C X1234 debited by 250.0 on date 05Oct26 trf to SWIGGY Refno 612345678901. If not u? call 1800111109. -SBI',
  )
  assert.ok(p)
  assert.equal(p.amount, 250)
  assert.equal(p.merchant, 'SWIGGY')
  assert.equal(p.upiRef, '612345678901')
})

test('Axis UPI/P2M debit: merchant and ref from UPI path, not footer', async () => {
  const p = await parse(
    'AX-AXISBK',
    'INR 320.00 debited\nA/c no. XX1234\n05-10-26, 12:00:00\nUPI/P2M/612345678901/BLINKIT\nNot you? SMS BLOCKUPI Cust ID to 919951860002\nAxis Bank',
  )
  assert.ok(p)
  assert.equal(p.amount, 320)
  assert.equal(p.merchant, 'BLINKIT')
  assert.equal(p.upiRef, '612345678901')
})

test('Kotak UPI sent to VPA', async () => {
  const p = await parse(
    'VK-KOTAKB',
    'Sent Rs.150.00 from Kotak Bank AC X1234 to swiggy.food@icici on 05-10-26.UPI Ref 612345678901. Not you, https://kotak.com/KBANKT/Fraud',
  )
  assert.ok(p)
  assert.equal(p.amount, 150)
  assert.equal(p.merchant, 'swiggy.food@icici')
  assert.equal(p.upiRef, '612345678901')
})

test('Paytm wallet payment ignores updated balance amount', async () => {
  const p = await parse(
    'VM-PAYTMB',
    'Paid Rs.75 to Chai Point from Paytm Balance. Updated Balance: Paytm Wallet- Rs 1,000. Txn ID 612345678901',
  )
  assert.ok(p)
  assert.equal(p.amount, 75)
  assert.equal(p.merchant, 'Chai Point')
})

test('prefers debit amount over available balance shown first', async () => {
  const p = await parse('AD-IDFCFB', 'Avl Bal Rs 10,000.00. Your A/C XX1234 has been debited with INR 499.00 at NETFLIX')
  assert.ok(p)
  assert.equal(p.amount, 499)
})

test('BOB "Dr. from ... Cr. to" debit', async () => {
  const p = await parse(
    'BP-BOBTXN',
    'Rs.250.00 Dr. from A/C XXXXXX1234 and Cr. to swiggy@ybl. Ref:612345678901. AvlBal:Rs1000.00(2026:10:05 12:00:00). Not you? Call 18005700-BOB',
  )
  assert.ok(p)
  assert.equal(p.amount, 250)
  assert.equal(p.merchant, 'swiggy@ybl')
})

test('ATM withdrawal', async () => {
  const p = await parse('AD-SBIINB', 'Rs 2,000 withdrawn at SBI ATM S1AW000123 from A/c X1234 on 05Oct26. Avl Bal Rs 8,000')
  assert.ok(p)
  assert.equal(p.amount, 2000)
})

test('debit SMS with "never share OTP" footer is still parsed', async () => {
  const p = await parse(
    'VM-HDFCBK',
    'Rs.300 debited from A/c XX1234 to UBER on 05-10-26. UPI Ref 612345678901. Never share OTP/PIN with anyone.',
  )
  assert.ok(p)
  assert.equal(p.amount, 300)
})

test('footer helpline number is not used as ref (no false dedupe)', async () => {
  const { filterAndParseMessages } = await import('./smsParse.js')
  const footer = ' Not you? SMS BLOCK to 919951860002'
  const out = filterAndParseMessages([
    { id: '1', address: 'AXISBK', body: `Spent INR 100 at CAFE A on card XX1234.${footer}`, date: DATE },
    { id: '2', address: 'AXISBK', body: `Spent INR 200 at CAFE B on card XX1234.${footer}`, date: DATE },
  ])
  assert.equal(out.length, 2)
  assert.equal(out[0].upiRef, '')
})

const IGNORED = [
  ['credit', 'VM-HDFCBK', 'Rs.500 credited to your a/c XX1234 by VPA friend@ybl. UPI Ref 612345678901'],
  ['money received', 'VM-HDFCBK', 'Money Received - INR 500.00 in your HDFC Bank A/c xx1234 on 05-10-26 by A/c linked to VPA friend@okaxis'],
  ['refund', 'AD-ICICIB', 'Refund of Rs 250 for your Amazon order has been processed to your ICICI Bank Card XX1234'],
  ['cashback', 'VM-PAYTMB', 'Cashback of Rs 25 added to your Paytm Wallet'],
  ['txn OTP', 'AD-HDFCBK', '123456 is OTP for txn of INR 2,499.00 at AMAZON on HDFC Bank card ending 1234. Valid till 12:05. Do not share OTP'],
  ['promo', 'VM-HDFCBK', 'HDFC Bank: Get a pre-approved Personal Loan up to Rs 5,00,000 at low interest via UPI-linked offer. Apply now'],
  ['collect request', 'VM-GPAYIN', 'Ravi has requested money from you on Google Pay. On approving, Rs 500 will be debited from your account'],
  ['bill reminder', 'AD-SBICRD', 'Reminder: Payment of Rs 4,500 is due on 10-Oct-26 for your SBI Card XX1234'],
  ['failed txn', 'VM-KOTAKB', 'Your UPI transaction of Rs.250 to SWIGGY failed. Any amount debited will be refunded'],
  ['reversed', 'AD-AXISBK', 'INR 250 debited on 05-10-26 for UPI/P2M/612345678901/SWIGGY has been reversed to your A/c XX1234'],
]

for (const [label, address, body] of IGNORED) {
  test(`ignores ${label}`, async () => {
    assert.equal(await parse(address, body), null)
  })
}
