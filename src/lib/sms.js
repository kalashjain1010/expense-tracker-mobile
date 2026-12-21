import { PermissionsAndroid, Platform } from 'react-native'
import * as AndroidSms from 'android-sms'

export { isSmsSupported } from 'android-sms'

/**
 * @param {{ prompt?: boolean }} opts  prompt=false only checks (no system dialog), for background polling
 * @returns {Promise<'granted' | 'denied' | 'blocked' | 'unsupported'>}
 */
export async function ensureSmsPermission({ prompt = true } = {}) {
  if (Platform.OS !== 'android') return 'unsupported'
  const has = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.READ_SMS)
  if (has) return 'granted'
  if (!prompt) return 'denied'
  const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.READ_SMS, {
    title: 'SMS access',
    message: 'Expense Tracker reads bank/UPI debit SMS to suggest expenses. Messages stay on your phone until you confirm.',
    buttonPositive: 'Allow',
    buttonNegative: 'Deny',
  })
  if (result === PermissionsAndroid.RESULTS.GRANTED) return 'granted'
  if (result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) return 'blocked'
  return 'denied'
}

export async function listInboxSince(minDateMs, maxCount = 200) {
  return AndroidSms.listInbox({ minDateMs, maxCount })
}
