import { topic } from './topics'
import React from 'react'
import './metrics.css'

export function Metrics({ data, selected, source, t, analysis, go }) {
  const report = selected || data
  const q = report?.quality,
    w = report?.weekly
  const groups = (data?.groups || [])
    .map((g) => ({
      ...g,
      ...(source ? g.by_source?.find((x) => x.source === source) : {}),
    }))
    .filter((g) => g.solved || g.attempted)
    .sort((a, b) => b.solved - a.solved || b.attempted - a.attempted)
    .slice(0, 6)
  const list = selected ? [selected] : data?.by_source || []
  const max = Math.max(
    1,
    ...(w?.daily || []).map((d) => Math.max(d.solved || 0, d.attempted || 0)),
  )
  const labels = {
    consistency: t('活跃天数', 'Active days'),
    completion: t('尝试后通过', 'Solved among attempts'),
    recovery: t('同周有失败也有通过', 'Both failed and solved'),
  }
  return (
    <>
      <div className="metrics">
        <section>
          <h3>{t('训练质量指数', 'Training Quality Index')} · TQI</h3>
          <div className="quality">
            <strong>{q?.score ?? '—'}</strong>
            <small>{t('近 7 天 · 满分 100', 'Last 7 days · out of 100')}</small>
          </div>
          {q?.components.map((x) => (
            <div key={x.id} className="meter">
              <span>{labels[x.id]}</span>
              <progress max="100" value={x.score || 0} />
              <small>
                {x.denominator ? x.numerator + ' / ' + x.denominator : '—'}
              </small>
            </div>
          ))}
          <details>
            <summary>{t('如何计算', 'Method')}</summary>
            {t(
              '活跃达到 4 天占 40%，尝试题通过率占 35%，同周有失败也有通过的题占失败题的比例占 25%。缺项按可用权重折算。仅反映活动，不推断独立解题能力。',
              'Activity 40% (4 days), completion 35%, solved among failed 25%. Missing components are excluded. This does not measure independence.',
            )}
          </details>
        </section>
        <section>
          <h3>{t('每日练习', 'Daily practice')}</h3>
          <small>
            {t(
              '蓝色为尝试题数，青色为通过题数',
              'Blue · attempted    Teal · solved',
            )}
          </small>
          <div className="days">
            {w?.daily.map((d) => (
              <div
                key={d.date}
                title={
                  d.date +
                  ' · ' +
                  (d.attempted ?? '—') +
                  ' / ' +
                  (d.solved ?? '—')
                }
              >
                <b>
                  {d.attempted ?? '—'} / {d.solved ?? '—'}
                </b>
                <div>
                  <i
                    style={{ height: ((d.attempted || 0) * 100) / max + '%' }}
                  />
                  <i style={{ height: ((d.solved || 0) * 100) / max + '%' }} />
                </div>
                <small>{d.date.slice(5)}</small>
              </div>
            ))}
          </div>
        </section>
      </div>
      {analysis && (
        <section>
          <h3>{t('高频专题', 'Top groups')}</h3>
          <small>
            {t(
              '按累计通过数排序，点击查看专题。多标签题可进入多个专题。',
              'Ranked by total solves. A problem can appear in several groups.',
            )}
          </small>
          {groups.map((g) => (
            <button
              key={g.id}
              className="meter group"
              onClick={() => go('topics', { group: g.id })}
            >
              <span>{topic(g.name, t)}</span>
              <progress max={groups[0].solved || 1} value={g.solved || 0} />
              <b>{g.solved ?? '—'}</b>
            </button>
          ))}
          {!groups.length && (
            <p>{t('还没有匹配知识树的做题记录。', 'No topic matches yet.')}</p>
          )}
        </section>
      )}
      {analysis && (
        <section className="bands">
          <h3>{t('难度校准', 'Difficulty calibration')}</h3>
          <small>
            {t(
              '近 90 天 · 通过题数 / 尝试题数。各平台独立分档，样本少于 5 题仅列数量。',
              '90 days · solved / attempted, per judge. Rates require 5 problems.',
            )}
          </small>
          {list.map((r) => (
            <div key={r.source}>
              <h4>
                {r.source} · {r.calibration?.rated} / {r.calibration?.attempted}{' '}
                {t('题有难度', 'rated')}
              </h4>
              {r.calibration?.bands.map((b) => (
                <div className="meter" key={b.scale + b.band}>
                  <span>{b.band}</span>
                  <progress max={b.attempted} value={b.solved} />
                  <small>
                    {b.solved} / {b.attempted}{' '}
                    {b.attempted >= 5
                      ? ' · ' + Math.round((b.solved * 100) / b.attempted) + '%'
                      : ''}
                  </small>
                </div>
              ))}
              {!r.calibration?.rated && (
                <small>
                  {t(
                    '需要带日期的提交和对应难度。',
                    'Requires dated submissions with difficulty.',
                  )}
                </small>
              )}
            </div>
          ))}
        </section>
      )}
    </>
  )
}
