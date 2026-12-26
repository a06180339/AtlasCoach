import React, { useId, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'

const DAY = 86400
const signed = (value) => (value > 0 ? '+' + value : String(value))

function activityLevel(count) {
  if (count < 2) return count
  if (count < 4) return 2
  return count < 7 ? 3 : 4
}

export function ActivityCalendar({ activity, t }) {
  const [hovered, setHovered] = useState(null)
  const [cursor, setCursor] = useState(null)
  const cells = useRef([])
  if (!activity)
    return (
      <section className="activityCalendar">
        <h3>{t('年度练习热力图', 'Yearly activity')}</h3>
        <p>
          {t(
            '当前平台尚无已同步的做题记录。',
            'No synced practice history for this platform.',
          )}
        </p>
      </section>
    )
  const days = activity.days
  const firstWeekday = (new Date(days[0].date).getUTCDay() + 6) % 7
  const weeks = Math.ceil((firstWeekday + days.length) / 7)
  const selected = Math.min(days.length - 1, cursor ?? days.length - 1)
  const detail = days[hovered ?? selected]
  const months = days
    .map((day, index) => {
      if (day.date.slice(-2) !== '01' && index !== 0) return null
      const column = Math.floor((index + firstWeekday) / 7) + 1
      return { date: day.date, column }
    })
    .filter(
      (month, index, list) =>
        month && (index > 0 || !list.slice(1, 21).some(Boolean)),
    )

  function move(event, index) {
    const offsets = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }
    if (!(event.key in offsets)) return
    event.preventDefault()
    cells.current[
      Math.max(0, Math.min(days.length - 1, index + offsets[event.key]))
    ]?.focus()
  }

  return (
    <section className="activityCalendar">
      <div className="heading statsHeading">
        <div>
          <h3>{t('年度练习热力图', 'Yearly activity')}</h3>
          <small>
            {activity.start} — {activity.end} · UTC
          </small>
        </div>
        <div className="row streaks">
          <span>
            <b>{activity.active_days}</b> {t('年度活跃天', 'active days')}
          </span>
          <span>
            <b>{activity.current_streak}</b> {t('当前连续天', 'current streak')}
          </span>
          <span>
            <b>{activity.longest_streak}</b> {t('最长连续天', 'longest streak')}
          </span>
        </div>
      </div>
      <div className="heatScroll">
        <div className="heatGrid" style={{ '--weeks': weeks }}>
          {months.map(({ date, column }) => (
            <small
              className="heatMonth"
              key={date}
              style={{ gridColumn: column }}
            >
              {new Date(date).toLocaleDateString(t('zh-CN', 'en-US'), {
                month: 'short',
                timeZone: 'UTC',
              })}
            </small>
          ))}
          {days.map((day, index) => {
            const position = index + firstWeekday
            return (
              <button
                type="button"
                className="heatCell"
                data-level={activityLevel(day.problems)}
                key={day.date}
                ref={(el) => {
                  cells.current[index] = el
                }}
                style={{
                  gridColumn: Math.floor(position / 7) + 1,
                  gridRow: 2 + (position % 7),
                }}
                aria-label={
                  day.date +
                  ' · ' +
                  day.problems +
                  ' ' +
                  t('练习题', 'problems')
                }
                tabIndex={selected === index ? 0 : -1}
                onMouseEnter={() => setHovered(index)}
                onMouseLeave={() => setHovered(null)}
                onFocus={() => setCursor(index)}
                onClick={() => setCursor(index)}
                onKeyDown={(event) => move(event, index)}
              />
            )
          })}
        </div>
      </div>
      <div className="heading statsHeading heatFooter">
        <small>
          {detail.date} · {detail.problems} {t('题有记录', 'problems recorded')}{' '}
          · {detail.solved} {t('题通过', 'solved')}
        </small>
        <div className="row heatLegend">
          <small>{t('少', 'Less')}</small>
          {[0, 1, 2, 3, 4].map((level) => (
            <span className="heatCell" data-level={level} key={level} />
          ))}
          <small>{t('多', 'More')}</small>
        </div>
      </div>
      <small>
        {t(
          '只计已同步且有日期的活动。今日或昨日有记录时，连续打卡仍有效。',
          'Counts dated activity in local snapshots. A current streak can end today or yesterday.',
        )}
      </small>
    </section>
  )
}

const RANGES = [0, 365, 90]
const WIDTH = 900
const HEIGHT = 240
const PLOT = { left: 52, right: 864, top: 16, bottom: 203 }

export function RatingHistory({ history, asOf, t }) {
  const [range, setRange] = useState(0)
  const [picked, setPicked] = useState(null)
  const title = useId()
  const anchor = Date.parse(asOf + 'T23:59:59Z') / 1000
  const plotted = range
    ? history.filter((point) => point.time > anchor - range * DAY)
    : history
  const index = Math.min(picked ?? plotted.length - 1, plotted.length - 1)
  const point = plotted[index]
  const ratings = plotted.map((row) => row.rating)
  const min = ratings.reduce((a, b) => Math.min(a, b), Infinity)
  const max = ratings.reduce((a, b) => Math.max(a, b), -Infinity)
  const step = Math.max(50, Math.ceil((max - min) / 200) * 50)
  const low = Math.max(0, Math.floor((min - 1) / step) * step)
  const high = Math.max(low + step, Math.ceil((max + 1) / step) * step)
  const from = plotted[0]?.time
  const to = plotted.at(-1)?.time
  const x = (time) =>
    from === to
      ? (PLOT.left + PLOT.right) / 2
      : PLOT.left + ((time - from) / (to - from)) * (PLOT.right - PLOT.left)
  const y = (rating) =>
    PLOT.bottom - ((rating - low) / (high - low)) * (PLOT.bottom - PLOT.top)

  function choose(event) {
    const bounds = event.currentTarget.getBoundingClientRect()
    const cursor = ((event.clientX - bounds.left) * WIDTH) / bounds.width
    const nearest = plotted.reduce(
      (best, row, i) =>
        Math.abs(x(row.time) - cursor) <
        Math.abs(x(plotted[best].time) - cursor)
          ? i
          : best,
      0,
    )
    setPicked(nearest)
  }

  return (
    <section className="ratingHistory" aria-labelledby={title}>
      <div className="heading statsHeading">
        <div>
          <h3 id={title}>
            {t('Codeforces 评级历史', 'Codeforces rating history')}
          </h3>
          {history.length > 0 && (
            <small>
              {history.length} {t('场计分比赛', 'rated contests')} ·{' '}
              {t('当前', 'Latest')} {history.at(-1).rating} ·{' '}
              {t('最高', 'Peak')}{' '}
              {history.reduce((peak, row) => Math.max(peak, row.rating), 0)}
            </small>
          )}
        </div>
        {history.length > 0 && (
          <div className="row ratingRanges">
            {RANGES.map((days, i) => (
              <button
                key={days}
                className={range === days ? 'on' : ''}
                aria-pressed={range === days}
                onClick={() => {
                  setRange(days)
                  setPicked(null)
                }}
              >
                {
                  [
                    t('全部', 'All'),
                    t('近一年', '1 year'),
                    t('近 90 天', '90 days'),
                  ][i]
                }
              </button>
            ))}
          </div>
        )}
      </div>
      {point ? (
        <>
          <svg
            className="ratingPlot"
            viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
            role="img"
            aria-label={t(
              '评级随比赛日期变化的折线图',
              'Rating over contest dates',
            )}
            onPointerMove={(event) => {
              if (event.pointerType === 'mouse') choose(event)
            }}
            onClick={choose}
          >
            {Array.from(
              { length: Math.round((high - low) / step) + 1 },
              (_, i) => {
                const rating = low + i * step
                return (
                  <g className="ratingTick" key={rating}>
                    <line
                      x1={PLOT.left}
                      x2={PLOT.right}
                      y1={y(rating)}
                      y2={y(rating)}
                    />
                    <text x={PLOT.left - 10} y={y(rating) + 4} textAnchor="end">
                      {rating}
                    </text>
                  </g>
                )
              },
            )}
            {from !== to && (
              <g className="ratingTick">
                <text x={PLOT.left} y={HEIGHT - 8}>
                  {plotted[0].date}
                </text>
                <text x={PLOT.right} y={HEIGHT - 8} textAnchor="end">
                  {plotted.at(-1).date}
                </text>
              </g>
            )}
            <polyline
              className="ratingCurve"
              points={plotted
                .map((row) => `${x(row.time)},${y(row.rating)}`)
                .join(' ')}
            />
            <line
              className="ratingCursor"
              x1={x(point.time)}
              x2={x(point.time)}
              y1={PLOT.top}
              y2={PLOT.bottom}
            />
            <circle
              className="ratingDot"
              cx={x(point.time)}
              cy={y(point.rating)}
              r="5"
            />
          </svg>
          <div className="heading statsHeading ratingDetail">
            <div>
              <strong>
                <a
                  target="_blank"
                  rel="noreferrer"
                  href={'https://codeforces.com/contest/' + point.contest_id}
                >
                  {point.name}
                </a>
              </strong>
              <small>
                {point.date} · {point.old_rating} → {point.rating} (
                {signed(point.delta)})
                {point.rank && ' · ' + t('排名', 'Rank') + ' ' + point.rank}
              </small>
            </div>
            <div className="row">
              <button
                aria-label={t('上一场', 'Previous contest')}
                disabled={index === 0}
                onClick={() => setPicked(index - 1)}
              >
                <ChevronLeft />
              </button>
              <small>
                {index + 1} / {plotted.length}
              </small>
              <button
                aria-label={t('下一场', 'Next contest')}
                disabled={index === plotted.length - 1}
                onClick={() => setPicked(index + 1)}
              >
                <ChevronRight />
              </button>
            </div>
          </div>
        </>
      ) : (
        <p>
          {history.length
            ? t('这段时间没有计分比赛。', 'No rated contests in this range.')
            : t(
                '当前账号尚无已同步的评级记录。',
                'No synced rating changes for the current account.',
              )}
        </p>
      )}
    </section>
  )
}
