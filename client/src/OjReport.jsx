import { topic } from './topics'
import { Metrics } from './Metrics'
import { ActivityCalendar, RatingHistory } from './ActivityCharts'
import { UpsolveQueue, Weaknesses, WeeklyComparison } from './PracticeInsights'
import { luoguError } from './errors'
import React, { useState } from 'react'
import { ArrowRight, ChartNoAxesCombined } from 'lucide-react'
const number = (n) => (n == null ? '—' : n.toLocaleString())
const platform = (x, t) => (x === 'Luogu' ? t('洛谷', 'Luogu') : x)
export function OjTotals({ data, t, week = false }) {
  return (
    <div className="ojTotals">
      {data?.map((x) => (
        <div key={x.source}>
          <h3>{platform(x.source, t)}</h3>
          <div className="ojCount">
            <b>{number((week ? x.weekly : x.total)?.solved)}</b>
            <span>
              {t(
                week ? '近 7 天通过' : '累计通过',
                week ? 'solved this week' : 'solved in total',
              )}
            </span>
          </div>
          <small>
            {x.available === false
              ? t('等待账号同步', 'Awaiting account sync')
              : x.solve_source === 'cookie'
                ? t(
                    '登录同步 · 近 90 天提交',
                    'Signed in · 90 days of submissions',
                  )
                : x.solve_source === 'synced_public_solves'
                  ? t(
                      '洛谷公开通过 · Atlas 本地记录',
                      'Public Luogu solves and local Atlas records',
                    )
                  : x.source === 'Luogu'
                    ? t('Atlas 本地通过记录', 'Local Atlas solves')
                    : t('已同步提交记录', 'Synced submissions')}
          </small>
        </div>
      ))}
    </div>
  )
}
export function OjReport({ data, t, go, analysis, sync, syncNow }) {
  const [source, S] = useState('')
  const selected = data?.by_source?.find((row) => row.source === source)
  const weakness = (data?.weaknesses || []).filter(
    (row) => !source || row.source === source,
  )
  return (
    <article className="stack ojReport">
      <div className="heading">
        <div>
          <h1>
            {analysis
              ? t('做题分析', 'Analytics')
              : t('OJ 做题周报', 'OJ activity report')}
          </h1>
          <small>
            {data?.weekly?.start} — {data?.weekly?.end} · UTC
          </small>
        </div>
        <button onClick={() => go(analysis ? 'reports' : 'ability')}>
          <ChartNoAxesCombined />
          {analysis
            ? t('做题周报', 'Weekly report')
            : t('做题分析', 'Analytics')}
          <ArrowRight />
        </button>
      </div>
      <OjTotals
        data={selected ? [selected] : data?.by_source}
        t={t}
        week={!analysis}
      />
      <div className="row ojTabs">
        <button className={!source ? 'on' : ''} onClick={() => S('')}>
          {t('全部平台', 'All platforms')}
        </button>
        {data?.by_source?.map((x) => (
          <button
            key={x.source}
            className={source === x.source ? 'on' : ''}
            onClick={() => S(x.source)}
          >
            {platform(x.source, t)}
          </button>
        ))}
      </div>
      {!analysis && (
        <div className="row">
          <button onClick={() => go('settings')}>
            {t('绑定账号 / 配置 Cookie', 'Accounts / Cookie')}
          </button>
          <button
            disabled={sync.syncing}
            onClick={() => syncNow({ luogu_cookie: true })}
          >
            {t(
              '用已保存的洛谷 Cookie 绑定并同步',
              'Link with saved Luogu Cookie',
            )}
          </button>
          <small role="status">
            {sync.syncing
              ? t('同步中…', 'Syncing…')
              : sync.luogu_error
                ? luoguError(sync.luogu_error, t)
                : sync.luogu_cookie
                  ? t('洛谷 · 登录同步', 'Luogu · signed in')
                  : t('洛谷 · 公开或本地记录', 'Luogu · public or local')}
          </small>
        </div>
      )}
      {!analysis && <WeeklyComparison {...{ data, selected, t }} />}
      {analysis && data?.weekly && (
        <ActivityCalendar
          key={source}
          activity={(selected || data).activity}
          t={t}
        />
      )}
      {analysis && data && (!source || source === 'Codeforces') && (
        <RatingHistory
          history={data.rating_history || []}
          asOf={data.weekly?.end}
          t={t}
        />
      )}
      <Metrics {...{ data, selected, source, t, analysis, go }} />
      {!analysis && (
        <section>
          <h3>{t('平台记录', 'Platform activity')}</h3>
          <table>
            <thead>
              <tr>
                {[
                  t('平台', 'Platform'),
                  t('累计通过', 'Total solved'),
                  t('本周通过', 'Weekly solved'),
                  t('本周尝试', 'Weekly attempted'),
                  t('本周提交', 'Weekly submissions'),
                ].map((label) => (
                  <th key={label}>{label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(selected ? [selected] : data?.by_source || []).map((x) => (
                <tr key={x.source}>
                  <td>{platform(x.source, t)}</td>
                  <td>{number(x.total?.solved)}</td>
                  <td>{number(x.weekly?.solved)}</td>
                  <td>{number(x.weekly?.attempted)}</td>
                  <td>{number(x.weekly?.submissions)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <small>
            {t(
              '按题号去重。破折号表示缺少记录。各平台独立计数。',
              'Problems are deduplicated within each platform. A dash means data is unavailable.',
            )}
          </small>
          {(!selected || selected.source === 'Luogu') &&
            data?.by_source?.some(
              (x) =>
                x.source === 'Luogu' &&
                x.solve_source === 'synced_public_solves' &&
                x.undated_solves > 0,
            ) && (
              <p>
                {t(
                  '洛谷公开列表中无日期的通过题目计入累计通过。',
                  'Undated Luogu solves count toward the all-time total.',
                )}
              </p>
            )}
        </section>
      )}
      <Weaknesses rows={weakness} {...{ t, go }} />
      {analysis && data && (!source || source === 'Codeforces') && (
        <UpsolveQueue rows={data.upsolve || []} {...{ t, go }} />
      )}
      {analysis && (
        <section>
          <h3>{t('主题分布', 'Topic groups')}</h3>
          <table>
            <thead>
              <tr>
                {[
                  t('专题', 'Topic'),
                  t('已通过', 'Solved'),
                  t('有提交', 'Attempted'),
                ].map((x) => (
                  <th key={x}>{x}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data?.groups?.map((x) => {
                const values = source
                  ? x.by_source?.find((row) => row.source === source)
                  : x
                return (
                  <tr key={x.id}>
                    <td>
                      <button onClick={() => go('topics', { group: x.id })}>
                        {topic(x.name, t)}
                      </button>
                    </td>
                    <td>{number(values?.solved)}</td>
                    <td>{number(values?.attempted)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <small>
            {t(
              '一道题可关联多个专题，专题数量不宜相加。',
              'A problem may count toward multiple topics.',
            )}
          </small>
        </section>
      )}
    </article>
  )
}
