export function luoguError(code, t) {
  const errors = {
    unavailable: t(
      '该账号的练习记录目前无法公开读取。',
      'This account’s practice records are currently unavailable to the public.',
    ),
    cookie_missing: t(
      '请重新配置洛谷 Cookie。',
      'Configure your Luogu Cookie.',
    ),
    cookie_expired: t(
      '洛谷登录已失效，请更新 Cookie。',
      'Luogu session expired. Update the Cookie.',
    ),
    cookie_mismatch: t(
      '登录账号与绑定 UID 不符。请重新绑定。',
      'Account mismatch. Reconnect Luogu.',
    ),
    not_found: t('找不到这个洛谷 UID。', 'This Luogu UID was not found.'),
    rate_limited: t(
      '洛谷暂时限制了请求，请稍后重试。',
      'Luogu is rate limiting requests. Try again later.',
    ),
    network: t(
      '无法连接洛谷，请稍后重试。',
      'Could not reach Luogu. Try again later.',
    ),
    invalid_response: t(
      '洛谷返回了无法识别的练习记录。',
      'Luogu returned an unrecognized practice response.',
    ),
    incomplete: t(
      '洛谷返回的通过题目列表不完整。',
      'Luogu returned an incomplete list of solved problems.',
    ),
  }
  return errors[code] || String(code || '')
}
