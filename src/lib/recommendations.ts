export type RecommendationAction = 'view' | 'bookmark' | 'signup';
export type RecommendationSignal = {
  opportunityId: string;
  action: RecommendationAction;
  at: number;
};
export type RecommendationReason = 'profile' | 'activity' | 'profile-activity' | 'upcoming';
export type VolunteerQuizAnswers = {
  cause: string;
  contribution: string;
  availability: string;
  setting: string;
  impact: string;
};
export type OpportunityRecommendation<T> = {
  item: T;
  score: number;
  reason: RecommendationReason;
};

type TextRecord = Record<string, unknown>;

const HISTORY_LIMIT = 200;
const HISTORY_WINDOW_DAYS = 90;
const VIEW_COOLDOWN_MS = 10 * 60 * 1000;
const ACTION_WEIGHT: Record<RecommendationAction, number> = { view: 1, bookmark: 2, signup: 3 };
const STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from', 'in', 'into',
  'is', 'it', 'of', 'on', 'or', 'the', 'to', 'with', 'your', 'you', 'we', 'our',
  'volunteer', 'volunteers', 'volunteering', 'opportunity', 'opportunities', 'event', 'events'
]);
const PROFILE_FIELDS = [
  'interests', 'interest', 'skills', 'bio', 'career_cluster', 'career_clusters',
  'career_interest', 'preferred_categories', 'availability', 'description', 'org_name', 'mission'
];
const OPPORTUNITY_FIELDS = ['title', 'description', 'category', 'city', 'state', 'location'];

function historyKey(userId: number) {
  return `moxie.recommendation-history.v1.${userId}`;
}

function quizKey(userId: number) {
  return `moxie.volunteer-quiz.v1.${userId}`;
}

export function loadVolunteerQuiz(userId: number): VolunteerQuizAnswers | null {
  try {
    const raw = window.localStorage.getItem(quizKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<VolunteerQuizAnswers>;
    const fields: Array<keyof VolunteerQuizAnswers> = ['cause', 'contribution', 'availability', 'setting', 'impact'];
    return fields.every(field => typeof parsed[field] === 'string' && parsed[field]!.trim())
      ? parsed as VolunteerQuizAnswers
      : null;
  } catch {
    return null;
  }
}

export function saveVolunteerQuiz(userId: number, answers: VolunteerQuizAnswers) {
  try {
    window.localStorage.setItem(quizKey(userId), JSON.stringify(answers));
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'Browser storage is unavailable.';
    throw new Error(`Could not save volunteer quiz: ${detail}`);
  }
}

export function clearVolunteerQuiz(userId: number) {
  try {
    window.localStorage.removeItem(quizKey(userId));
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'Browser storage is unavailable.';
    throw new Error(`Could not clear volunteer quiz: ${detail}`);
  }
}

export function volunteerQuizProfile(answers: VolunteerQuizAnswers): TextRecord {
  const terms = [
    answers.cause,
    answers.contribution,
    answers.availability,
    answers.setting,
    answers.impact,
  ];
  return {
    interests: terms.join(' '),
    skills: terms.join(' '),
    preferred_categories: answers.cause,
    availability: `${answers.availability} ${answers.setting}`,
  };
}

function isAction(value: unknown): value is RecommendationAction {
  return value === 'view' || value === 'bookmark' || value === 'signup';
}

function isSignal(value: unknown): value is RecommendationSignal {
  if (!value || typeof value !== 'object') return false;
  const signal = value as Record<string, unknown>;
  return typeof signal.opportunityId === 'string' && signal.opportunityId.length > 0 &&
    isAction(signal.action) && typeof signal.at === 'number' && Number.isFinite(signal.at);
}

export function loadRecommendationHistory(userId: number): RecommendationSignal[] {
  try {
    const raw = window.localStorage.getItem(historyKey(userId));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || !parsed.every(isSignal)) {
      throw new Error('Saved recommendation history has an invalid format.');
    }
    return parsed.slice(-HISTORY_LIMIT);
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'Browser storage is unavailable.';
    throw new Error(`Could not read recommendation history: ${detail}`);
  }
}

export function saveRecommendationHistory(userId: number, history: RecommendationSignal[]) {
  try {
    window.localStorage.setItem(historyKey(userId), JSON.stringify(history.slice(-HISTORY_LIMIT)));
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'Browser storage is unavailable.';
    throw new Error(`Could not save recommendation history: ${detail}`);
  }
}

export function clearRecommendationHistory(userId: number) {
  try {
    window.localStorage.removeItem(historyKey(userId));
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'Browser storage is unavailable.';
    throw new Error(`Could not clear recommendation history: ${detail}`);
  }
}

export function appendRecommendationSignal(
  history: RecommendationSignal[],
  opportunityId: string,
  action: RecommendationAction,
  at = Date.now()
): RecommendationSignal[] {
  const previous = history[history.length - 1];
  if (action === 'view' && previous?.opportunityId === opportunityId &&
      previous.action === action && at - previous.at < VIEW_COOLDOWN_MS) {
    return [...history.slice(0, -1), { ...previous, at }];
  }
  return [...history, { opportunityId, action, at }].slice(-HISTORY_LIMIT);
}

export function opportunityRecommendationId(item: TextRecord) {
  const value = item.opportunityID ?? item.$id;
  return value == null ? '' : String(value);
}

function asText(value: unknown): string {
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (Array.isArray(value)) return value.map(asText).join(' ');
  return '';
}

function tokenize(value: string) {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .match(/[a-z0-9]{2,}/g)?.filter(token => !STOP_WORDS.has(token)) || [];
}

function textFromFields(record: TextRecord | null, fields: string[]) {
  if (!record) return '';
  return fields.map(field => asText(record[field])).join(' ');
}

function normalizedVector(values: Map<string, number>) {
  const length = Math.sqrt(Array.from(values.values()).reduce((sum, value) => sum + value * value, 0));
  if (!length) return new Map<string, number>();
  return new Map(Array.from(values, ([term, value]) => [term, value / length]));
}

function termFrequencyVector(tokens: string[], idf: Map<string, number>) {
  const counts = new Map<string, number>();
  for (const token of tokens) counts.set(token, (counts.get(token) || 0) + 1);
  const total = tokens.length || 1;
  return normalizedVector(new Map(Array.from(counts, ([term, count]) =>
    [term, (count / total) * (idf.get(term) || 1)])));
}

function cosine(left: Map<string, number>, right: Map<string, number>) {
  let score = 0;
  for (const [term, value] of left) score += value * (right.get(term) || 0);
  return score;
}

function eventDate(item: TextRecord) {
  const value = asText(item.event_date).trim();
  if (!value) return Number.POSITIVE_INFINITY;
  const parsed = new Date(value).getTime();
  return Number.isNaN(parsed) ? Number.POSITIVE_INFINITY : parsed;
}

export function recommendOpportunities<T extends TextRecord>(
  opportunities: T[],
  profile: TextRecord | null,
  history: RecommendationSignal[],
  now = Date.now()
): OpportunityRecommendation<T>[] {
  const opportunityTokens = opportunities.map(item => tokenize(textFromFields(item, OPPORTUNITY_FIELDS)));
  const profileTokens = tokenize(textFromFields(profile, PROFILE_FIELDS));
  const tokensById = new Map<string, string[]>();
  opportunities.forEach((item, index) => {
    const id = opportunityRecommendationId(item);
    if (id) tokensById.set(id, opportunityTokens[index]);
  });

  const documentFrequencies = new Map<string, number>();
  const corpus = profileTokens.length ? [...opportunityTokens, profileTokens] : opportunityTokens;
  for (const tokens of corpus) {
    for (const term of new Set(tokens)) documentFrequencies.set(term, (documentFrequencies.get(term) || 0) + 1);
  }
  const idf = new Map(Array.from(documentFrequencies, ([term, frequency]) =>
    [term, Math.log((corpus.length + 1) / (frequency + 1)) + 1]));

  const profileVector = termFrequencyVector(profileTokens, idf);
  const behaviorTerms = new Map<string, number>();
  const maxAge = HISTORY_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  for (const signal of history) {
    if (!isSignal(signal) || now < signal.at || now - signal.at > maxAge) continue;
    const tokens = tokensById.get(signal.opportunityId);
    if (!tokens?.length) continue;
    const ageDays = (now - signal.at) / (24 * 60 * 60 * 1000);
    const weight = ACTION_WEIGHT[signal.action] * Math.exp(-ageDays / 45);
    const counts = new Map<string, number>();
    for (const token of tokens) counts.set(token, (counts.get(token) || 0) + 1);
    for (const [term, count] of counts) {
      const contribution = weight * count / tokens.length;
      behaviorTerms.set(term, (behaviorTerms.get(term) || 0) + contribution);
    }
  }
  const behaviorVector = normalizedVector(new Map(Array.from(behaviorTerms, ([term, value]) =>
    [term, Math.log1p(value) * (idf.get(term) || 1)])));
  const hasProfile = profileVector.size > 0;
  const hasBehavior = behaviorVector.size > 0;

  const results = opportunities.map((item, index) => {
    const itemVector = termFrequencyVector(opportunityTokens[index], idf);
    const profileScore = cosine(itemVector, profileVector);
    const behaviorScore = cosine(itemVector, behaviorVector);
    const score = hasProfile && hasBehavior
      ? profileScore * 0.6 + behaviorScore * 0.4
      : hasProfile ? profileScore : hasBehavior ? behaviorScore : 0;
    const reason: RecommendationReason = profileScore > 0 && behaviorScore > 0
      ? 'profile-activity'
      : profileScore > 0 ? 'profile'
        : behaviorScore > 0 ? 'activity' : 'upcoming';
    return { item, score, reason, originalIndex: index };
  });

  return results
    .sort((left, right) => right.score - left.score ||
      eventDate(left.item) - eventDate(right.item) || left.originalIndex - right.originalIndex)
    .map(({ item, score, reason }) => ({ item, score, reason }));
}
