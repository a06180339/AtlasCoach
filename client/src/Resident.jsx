import React, { useEffect, useRef, useState } from 'react'
const call = (name, args) => window.__TAURI__.core.invoke(name, args)
const on = (k) => localStorage.getItem('coach.' + k) === '1'
export function notify(message) {
  if (on('alerts'))
    call('remind', { message }).catch(() =>
      console.warn('Notification unavailable'),
    )
}
export function PreferencesPanel({ api, t }) {
  const [msg, set] = useState('')
  return (
    <section>
      <h3>{t('后台与数据', 'Background and data')}</h3>
      {['tray', 'alerts', 'sync', 'backup'].map((key, i) => (
        <label className="line" key={key}>
          <input
            type="checkbox"
            defaultChecked={on(key)}
            onChange={(e) => {
              localStorage.setItem('coach.' + key, e.target.checked ? '1' : '0')
              if (key === 'tray')
                call('resident_mode', { enabled: e.target.checked })
              if (key === 'alerts')
                notify(t('通知已开启', 'Notifications enabled'))
            }}
          />
          {t(
            [
              '关闭窗口时驻留托盘',
              '专注结束和赛前 15 分钟通知',
              '后台检查账号与赛程更新',
              '每日自动备份计划、同步设置和个人题库',
            ][i],
            [
              'Close to tray',
              'Focus and 15-minute contest reminders',
              'Background sync checks',
              'Daily planner, sync settings and personal library backup',
            ][i],
          )}
        </label>
      ))}
      <button
        onClick={() =>
          api('backup', {})
            .then((r) => set(r.name))
            .catch((e) => set(e.message))
        }
      >
        {t('立即备份', 'Back up now')}
      </button>
      <small> %LOCALAPPDATA%/AtlasCoach/backups · {msg}</small>
    </section>
  )
}
export function Background({ events, api, t, refresh, fail }) {
  const latest = useRef()
  latest.current = () => {
    const remaining = events.filter(
      (e) =>
        e.start_time > Date.now() / 1000 &&
        e.start_time <= Date.now() / 1000 + 900,
    )
    if (on('alerts'))
      for (const e of remaining) {
        const key = 'contest.' + e.platform + '.' + e.start_time + '.' + e.id
        if (!on(key)) {
          localStorage.setItem('coach.' + key, '1')
          notify(t('即将开赛 · ', 'Starting soon · ') + (e.name || e.title))
        }
      }
    const day = new Date().toISOString().slice(0, 10)
    if (on('backup') && localStorage.getItem('coach.backed') !== day)
      api('backup', {})
        .then(() => localStorage.setItem('coach.backed', day))
        .catch(fail)
  }
  useEffect(() => {
    if (window.__atlasSmoke) return
    call('resident_mode', { enabled: on('tray') }).catch(fail)
    const check = setInterval(() => latest.current(), 30000)
    const sync = setInterval(() => {
      if (on('sync')) refresh()
    }, 300000)
    return () => {
      clearInterval(check)
      clearInterval(sync)
    }
  }, [])
  return null
}
