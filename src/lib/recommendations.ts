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

//These 2 are the primary documents that the tf-idf algorithm uses
const PROFILE_FIELDS = ['interests', 'interest', 'skills', 'bio', 'career_cluster', 'career_clusters',
  'career_interest', 'preferred_categories', 'availability', 'description', 'org_name', 'mission'];
const OPPORTUNITY_FIELDS = ['title', 'description', 'category', 'city', 'state', 'location'];

//Using the history of the user to recommend opportunities.
function historyKey(userId: number) {
  return `moxie.recommendation-history.v1.${userId}`;
}
//Using the quiz answers of the user to recommend opportunities for the future.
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
//Saving the quiz answers of the user to local storage for future recommendations.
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
//First part of the TF-IDF: Term Frequency.
//This is the function that counts up the words based on the tokenized words
//For example, if the word "volunteer" appears 3 times in the profile, it will count that and return a vector with the term "volunteer" and its frequency.
function termFrequencyVector(tokens: string[], idf: Map<string, number>) {
  const counts = new Map<string, number>();
  //Here we are counting the frequency of each token in the tokens array and storing it in the counts map
  //The for loop iterates over each token in the tokens array and increments its count in the counts map
  for (const token of tokens){
    //If the token is already in the counts map, we increment its count by 1, otherwise we set its count to 1
    counts.set(token, (counts.get(token) || 0) + 1);
  }
  //It adds up the total number of tokens in the tokens array and stores it in the total variable. If there are no tokens, it sets total to 1 to avoid division by zero.
  const total = tokens.length || 1;
  
  //The function then returns a normalized vector of term frequencies, where each term's frequency is divided by the total number of tokens and multiplied by its inverse document frequency (IDF) value from the idf map. If a term does not have an IDF value, it defaults to 1.
  return normalizedVector(new Map(Array.from(counts, ([term, count]) =>
    //This is where the idf and term frequency are combined to create the tf-idf vector. The term frequency is normalized by dividing the count of each term by the total number of terms, and then multiplied by the idf value for that term.
    [term, (count / total) * (idf.get(term) || 1)])));
}
//Cosine similarity is a measure of similarity between two non-zero vectors of an inner product space that measures the cosine of the angle between them. 
//In this case, it is used to compare the similarity between the term frequency vectors of the profile and the opportunities. The cosine similarity score ranges from -1 to 1, where 1 indicates that the vectors are identical, 0 indicates that they are orthogonal (no similarity), and -1 indicates that they are diametrically opposed.
//This function calculates the cosine similarity between two vectors represented as maps of terms to their corresponding values. It computes the dot product of the two vectors and returns the resulting score, which indicates how similar the two vectors are in terms of their direction in a multi-dimensional space.
function cosine(left: Map<string, number>, right: Map<string, number>) {
  //score is initialized to 0. It will be used to accumulate the dot product of the two vectors represented by the left and right maps.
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
  //Tokenizing the text from the opportunities fields and the profile fields. The tokenize function takes a string and splits it into an array of tokens (words) based on certain criteria, such as removing stop words and normalizing the text. The textFromFields function extracts the relevant text from the specified fields of each opportunity and the profile.
  const opportunityTokens = opportunities.map(item => 
    tokenize(textFromFields(item, OPPORTUNITY_FIELDS))
  );
  //Tokenizing the text from the profile fields. If the profile is null, it will return an empty array.
  const profileTokens = tokenize(textFromFields(profile, PROFILE_FIELDS));

  const tokensById = new Map<string, string[]>();
  opportunities.forEach((item, index) => {
    const id = opportunityRecommendationId(item);
    if (id) tokensById.set(id, opportunityTokens[index]);
  });
  //Here we are creating a map called documentFrequencies to store the frequency of each term across all documents (opportunities and profile). 
  const documentFrequencies = new Map<string, number>();
  //Creating a corpus that includes both opportunity tokens and profile tokens if profile tokens exist. If profile tokens are empty, it only includes opportunity tokens.
  const corpus = profileTokens.length ? [...opportunityTokens, profileTokens] : opportunityTokens;
  //The for loop iterates over each document (tokens) in the corpus. For each document, it creates a Set of unique terms (to avoid counting duplicates within the same document).
  //Then, for each unique term, it updates the documentFrequencies map by incrementing the count for that term. 
  //If the term is not already in the map, it initializes its count to 1. 
  //This process effectively counts how many documents contain each term across the entire corpus.
  for (const tokens of corpus) {
    //Another for loop iterates over each unique term in the Set of tokens. For each term, it updates the documentFrequencies map by either incrementing its existing count or initializing it to 1 if it doesn't exist yet. This ensures that each term's frequency reflects the number of documents in which it appears, rather than the total occurrences across all documents.
    for (const term of new Set(tokens)) documentFrequencies.set(term, (documentFrequencies.get(term) || 0) + 1);
  }
  //Calculating the IDF for each term in the documentFrequencies map.
  //The IDF is computed using the formula: log((N + 1) / (df + 1)) + 1, where N is the total number of documents in the corpus and df is the document frequency of the term. This formula helps to reduce the weight of terms that appear frequently across many documents, while giving more importance to terms that are unique or less common.
  const idf = new Map(Array.from(documentFrequencies, ([term, frequency]) =>
    //Applying that formula using the Math library to calculate the logarithm of the length of the collection of documents
    //Collections of documents is called a corpus so the length is the total number of documents
    //Adding by one to the numerator and denominator to avoid division by zero and to smooth the IDF values.
    [term, Math.log((corpus.length + 1) / (frequency + 1)) + 1]));
  //Again I'm using the termFrequencyVector function to vectorize profile information
  const profileVector = termFrequencyVector(profileTokens, idf);
  //This is for the behaviors that the user exhibits in the program
  const behaviorTerms = new Map<string, number>();

  const maxAge = HISTORY_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  for (const signal of history) {
    if (!isSignal(signal) || now < signal.at || now - signal.at > maxAge){
      continue;
    }
    const tokens = tokensById.get(signal.opportunityId);
    if (!tokens?.length){
      continue;
    }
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
