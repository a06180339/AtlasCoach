import { topic } from './topics'
import React, { useState } from 'react'
import { ArrowRight, Download, Plus } from 'lucide-react'
import luoguBands from '../../luogu.json'
import { download } from './tool-download'

const number = (value) => (value == null ? '—' : value.toLocaleString())

const weekFields = (t) => [
  ['solved', t('通过题数', 'Problems solved')],
  ['attempted', t('尝试题数', 'Problems attempted')],
  ['submissions', t('提交次数', 'Submissions')],
  ['active_days', t('活跃天数', 'Active days')],
]

function delta(current, previous) {
  return current == null || previous == null ? null : current - previous
}

function exportWeek(reports, t) {
  const rows = [
    [
      t('平台', 'Platform'),
      t('指标', 'Metric'),
      t('本期起始 (UTC)', 'Current start (UTC)'),
      t('本期结束 (UTC)', 'Current end (UTC)'),
      t('本期', 'Current'),
      t('上期起始 (UTC)', 'Prior start (UTC)'),
      t('上期结束 (UTC)', 'Prior end (UTC)'),
      t('上期', 'Prior'),
      t('变化', 'Change'),
    ],
  ]
  for (const { source, weekly, previous_week: previous } of reports) {
    for (const [field, label] of weekFields(t)) {
      rows.push([
        source,
        label,
        weekly.start,
        weekly.end,
        weekly[field],
        previous.start,
        previous.end,
        previous[field],
        delta(weekly[field], previous[field]),
      ])
    }
  }
  const csv = rows
    .map((row) =>
      row
        .map((value) => '"' + String(value ?? '').replaceAll('"', '""') + '"')
        .join(','),
    )
    .join('\r\n')
  download(
    '\ufeff' + csv,
    'atlas-weekly-' + reports[0].weekly.end + '.csv',
    'text/csv;charset=utf-8',
  )
}

export function WeeklyComparison({ data, selected, t }) {
  const report = selected || data
  if (!report?.weekly || !report.previous_week) return null
  const current = report.weekly
  const previous = report.previous_week
  const reports = selected
    ? [selected]
    : [{ ...data, source: t('全部平台', 'All platforms') }, ...data.by_source]
  return (
    <section className="weeklyComparison">
      <div className="heading statsHeading">
        <div>
          <h3>{t('相邻两周对比', 'Week-over-week comparison')}</h3>
          <small>
            {t('每期 7 天 · UTC', 'Two consecutive 7-day periods · UTC')}
          </small>
        </div>
        <button onClick={() => exportWeek(reports, t)}>
          <Download />
          {t('导出 CSV', 'Export CSV')}
        </button>
      </div>
      <div className="insightsTableScroll">
        <table>
          <thead>
            <tr>
              <th scope="col">{t('指标', 'Metric')}</th>
              <th scope="col">
                {t('本期', 'Current')}
                <small>
                  {current.start} — {current.end}
                </small>
              </th>
              <th scope="col">
                {t('上期', 'Prior')}
                <small>
                  {previous.start} — {previous.end}
                </small>
              </th>
              <th scope="col">{t('变化', 'Change')}</th>
            </tr>
          </thead>
          <tbody>
            {weekFields(t).map(([field, label]) => {
              const change = delta(current[field], previous[field])
              return (
                <tr key={field}>
                  <th scope="row">{label}</th>
                  <td>{number(current[field])}</td>
                  <td>{number(previous[field])}</td>
                  <td data-change={Math.sign(change ?? 0)}>
                    {change > 0 ? '+' : ''}
                    {number(change)}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function PracticeProblem({ problem, detail, t, go }) {
  const difficulty =
    problem.source === 'Luogu'
      ? luoguBands[problem.difficulty]
      : problem.difficulty
  return (
    <li className="practiceProblem">
      <div>
        <strong>
          {problem.number}
          {problem.title !== problem.number && ' · ' + problem.title}
        </strong>
        {(detail || difficulty) && (
          <small>{[detail, difficulty].filter(Boolean).join(' · ')}</small>
        )}
      </div>
      <button
        disabled={!problem.url}
        onClick={() => go('sessions', { problem: problem.url })}
      >
        <Plus />
        {t('加入训练', 'Add to training')}
      </button>
    </li>
  )
}

export function Weaknesses({ rows, t, go }) {
  return (
    <section className="practiceInsights">
      <h3>{t('薄弱专题', 'Weakness report')}</h3>
      <p>
        {t(
          '同一平台近 90 天提交至少 3 题，且至少 2 题失败后仍未通过。',
          'Topics with at least 3 attempted and 2 unresolved problems on one judge in the last 90 days.',
        )}
      </p>
      {rows.map((row) => (
        <details className="practiceTopic" key={row.source + '/' + row.tag}>
          <summary>
            <span>
              <strong>{topic(row.tag, t)}</strong>
              <small>
                {row.source === 'Luogu' ? t('洛谷', 'Luogu') : row.source} ·{' '}
                {row.solved} / {row.attempted} {t('已通过', 'solved')}
              </small>
            </span>
            <b>
              {row.unresolved} {t('待解决', 'unresolved')}
            </b>
          </summary>
          <ul className="practiceList">
            {row.problems?.map((problem) => (
              <PracticeProblem key={problem.number} {...{ problem, t, go }} />
            ))}
          </ul>
          <button
            onClick={() =>
              go('bank', {
                source: row.source,
                tag: row.tag,
                completion: 'open',
              })
            }
          >
            {t('题库同类练习', 'More problems in the bank')}
            <ArrowRight />
          </button>
        </details>
      ))}
      {!rows.length && (
        <p>
          {t('暂时没有足够的提交数据。', 'More submission history is needed.')}
        </p>
      )}
    </section>
  )
}

export function UpsolveQueue({ rows, t, go }) {
  const [onlyAttempted, setOnlyAttempted] = useState(false)
  const [limit, setLimit] = useState(8)
  const visible = rows.filter((row) => !onlyAttempted || row.attempted)
  return (
    <section className="practiceInsights upsolveQueue">
      <div className="heading statsHeading">
        <div>
          <h3>{t('Codeforces 赛后补题', 'Codeforces upsolve queue')}</h3>
          <small>
            {t(
              '在已参赛场次中，匹配本地题库和提交里尚未通过的题目。',
              'Unsolved problems from your rated contests found in the local bank and submissions.',
            )}
          </small>
        </div>
        {rows.length > 0 && (
          <button
            className={onlyAttempted ? 'on' : ''}
            aria-pressed={onlyAttempted}
            onClick={() => {
              setOnlyAttempted((value) => !value)
              setLimit(8)
            }}
          >
            {t('只看尝试过', 'Previously attempted')}
          </button>
        )}
      </div>
      {visible.length > 0 ? (
        <>
          <ul className="practiceList">
            {visible.slice(0, limit).map((problem) => (
              <PracticeProblem
                key={problem.number}
                detail={
                  problem.contest_date +
                  ' · ' +
                  problem.contest_name +
                  (problem.attempted ? ' · ' + t('尝试过', 'Attempted') : '')
                }
                {...{ problem, t, go }}
              />
            ))}
          </ul>
          {visible.length > limit && (
            <button onClick={() => setLimit((value) => value + 8)}>
              {t('查看更多', 'Show more')} · {visible.length - limit}
            </button>
          )}
        </>
      ) : (
        <p>
          {t(
            '当前筛选下没有待补题目。',
            'No upsolve problems match this view.',
          )}
        </p>
      )}
    </section>
  )
}
