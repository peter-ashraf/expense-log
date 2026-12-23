import { util } from './bridge';

const LATE_NIGHT_QUOTES = [
  'Quiet hours check-in — log what you need and get some rest.',
  'Late-night review — your numbers are neatly tucked away.',
  'After-hours clarity — wrap up and recharge tonight.',
];

const LOGGED_TODAY_QUOTES = [
  "Today's spending is logged — staying right on top of things.",
  'Up to date for today. Clean habits compound fast.',
  'Everything logged cleanly — peace of mind intact.',
];

const OVER_PACE_QUOTES = [
  'Slightly ahead of budget pace — a calm reset goes a long way.',
  'Spending is running warm today — worth a quick glance.',
  'Pace is a bit above target — easy to steer back this week.',
];

const UNDER_PACE_QUOTES = [
  'Comfortably under budget pace — solid rhythm this month.',
  'Smooth spending pace — breathing room looks good.',
  'Well within your plan today — keep the steady streak.',
];

const INCOME_TODAY_QUOTES = [
  'Fresh inflow logged today — nice cushion added.',
  'Income in the books — ready to plan ahead.',
];

const MORNING_QUOTES = [
  'A clean ledger for a calm day ahead.',
  'Fresh morning, clear numbers — ready when you are.',
  'Steady habits make budgeting effortless.',
];

const AFTERNOON_QUOTES = [
  'Midday snapshot ready — track as you go.',
  'A quick check keeps the whole month effortless.',
  'Plenty of day left — clear view of every balance.',
];

const EVENING_QUOTES = [
  'Evening wrap-up — review today and unwind.',
  'Quiet evening check-in — log what matters and rest easy.',
  'Winding down cleanly — tomorrow starts balanced.',
];

const pickBySeed = (list, seedStr) => {
  let hash = 0;
  for (let i = 0; i < seedStr.length; i += 1) {
    hash = (hash * 31 + seedStr.charCodeAt(i)) >>> 0;
  }
  return list[hash % list.length];
};

const getFirstName = (displayName) => {
  if (typeof displayName !== 'string') return '';
  const trimmed = displayName.trim();
  if (!trimmed) return '';
  return trimmed.split(/\s+/)[0] || '';
};

export function getExpenseHeaderGreeting({
  displayName = '',
  allEntries = [],
  monthSpent = 0,
  effectiveBudget = 0,
  nextSub = null,
  month = '',
  now = new Date(),
} = {}) {
  const current = now instanceof Date ? now : new Date(now);
  const hour = current.getHours();
  const firstName = getFirstName(displayName);
  const todayKey = util.todayStr();

  const salutation =
    hour >= 5 && hour < 12
      ? 'Good morning'
      : hour >= 12 && hour < 17
        ? 'Good afternoon'
        : 'Good evening';

  const greeting = firstName ? `${salutation}, ${firstName}` : salutation;

  const todayEntries = (Array.isArray(allEntries) ? allEntries : []).filter((e) => e?.date === todayKey);
  const hasLoggedToday = todayEntries.length > 0;
  const hasIncomeToday = todayEntries.some((e) => e?.type === 'income');

  const isCurrentMonth = !month || month === todayKey.slice(0, 7);
  let overPace = false;
  let underPace = false;
  if (isCurrentMonth && effectiveBudget > 0) {
    const [y, m] = todayKey.slice(0, 7).split('-').map(Number);
    const daysInMonth = new Date(y, m, 0).getDate();
    const day = Math.max(1, Number(todayKey.slice(8, 10)));
    const expected = (effectiveBudget / daysInMonth) * day;
    if (monthSpent > expected * 1.12) overPace = true;
    else if (day >= 3 && monthSpent < expected * 0.92) underPace = true;
  }

  // Upcoming bill due within 2 days takes gentle priority
  if (
    nextSub &&
    !nextSub.paused &&
    !nextSub.paidThisMonth &&
    !nextSub.skippedThisMonth &&
    nextSub.daysLeft >= 0 &&
    nextSub.daysLeft <= 2
  ) {
    const when = nextSub.daysLeft === 0 ? 'today' : nextSub.daysLeft === 1 ? 'tomorrow' : 'in 2 days';
    return {
      greeting,
      subtitle: `${nextSub.name} renews ${when} — quick heads-up.`,
    };
  }

  let pool;
  let contextKey;

  if (hour >= 22 || hour < 5) {
    pool = LATE_NIGHT_QUOTES;
    contextKey = 'late';
  } else if (hasIncomeToday) {
    pool = INCOME_TODAY_QUOTES;
    contextKey = 'income';
  } else if (overPace) {
    pool = OVER_PACE_QUOTES;
    contextKey = 'over';
  } else if (hasLoggedToday) {
    pool = LOGGED_TODAY_QUOTES;
    contextKey = 'logged';
  } else if (underPace) {
    pool = UNDER_PACE_QUOTES;
    contextKey = 'under';
  } else if (hour < 12) {
    pool = MORNING_QUOTES;
    contextKey = 'am';
  } else if (hour < 17) {
    pool = AFTERNOON_QUOTES;
    contextKey = 'pm';
  } else {
    pool = EVENING_QUOTES;
    contextKey = 'eve';
  }

  return {
    greeting,
    subtitle: pickBySeed(pool, `${todayKey}:${contextKey}`),
  };
}
