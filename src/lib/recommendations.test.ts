import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  appendRecommendationSignal, clearRecommendationHistory, clearVolunteerQuiz,
  loadRecommendationHistory, loadVolunteerQuiz, recommendOpportunities, saveRecommendationHistory,
  saveVolunteerQuiz, volunteerQuizProfile, type RecommendationSignal, type VolunteerQuizAnswers
} from './recommendations';

const opportunities = [
  { $id: 'cleanup', opportunityID: 1, title: 'Wetland cleanup', description: 'Restore habitat and protect native plants', category: 'Environment', event_date: '2027-01-10' },
  { $id: 'pantry', opportunityID: 2, title: 'Food pantry support', description: 'Pack meals and distribute groceries', category: 'Community', event_date: '2027-01-12' },
  { $id: 'tutoring', opportunityID: 3, title: 'Youth tutoring', description: 'Help students practice reading and math', category: 'Education', event_date: '2027-01-15' }
];

describe('opportunity recommendations', () => {
  it('ranks opportunities using profile interests', () => {
    const result = recommendOpportunities(opportunities, { skills: 'habitat restoration native plants' }, [], Date.parse('2027-01-01'));

    expect(result[0].item.$id).toBe('cleanup');
    expect(result[0].reason).toBe('profile');
  });

  it('learns from viewed and saved opportunities when profile interests are empty', () => {
    const history: RecommendationSignal[] = [
      { opportunityId: '2', action: 'view', at: Date.parse('2026-12-30') },
      { opportunityId: '2', action: 'bookmark', at: Date.parse('2026-12-31') }
    ];
    const result = recommendOpportunities(opportunities, null, history, Date.parse('2027-01-01'));

    expect(result[0].item.$id).toBe('pantry');
    expect(result[0].reason).toBe('activity');
  });

  it('weights signups more heavily than a single detail view', () => {
    const choices = [
      { $id: 'park', opportunityID: 1, title: 'Garden plants', description: 'Care for native plants', event_date: '2027-01-10' },
      { $id: 'class', opportunityID: 2, title: 'Reading class', description: 'Support student reading', event_date: '2027-01-12' }
    ];
    const history: RecommendationSignal[] = [
      { opportunityId: '1', action: 'signup', at: Date.parse('2026-12-31') },
      { opportunityId: '2', action: 'view', at: Date.parse('2026-12-31') }
    ];
    const result = recommendOpportunities(choices, null, history, Date.parse('2027-01-01'));

    expect(result[0].item.$id).toBe('park');
    expect(result[0].score).toBeGreaterThan(result[1].score);
  });

  it('uses upcoming date order as an honest fallback without profile or activity data', () => {
    const result = recommendOpportunities(opportunities, null, [], Date.parse('2027-01-01'));

    expect(result.map(item => item.item.$id)).toEqual(['cleanup', 'pantry', 'tutoring']);
    expect(result.every(item => item.reason === 'upcoming')).toBe(true);
  });

  it('does not use expired behavioral signals', () => {
    const history: RecommendationSignal[] = [
      { opportunityId: '2', action: 'signup', at: Date.parse('2026-01-01') }
    ];
    const result = recommendOpportunities(opportunities, null, history, Date.parse('2027-01-01'));

    expect(result[0].item.$id).toBe('cleanup');
    expect(result[0].reason).toBe('upcoming');
  });
});

describe('recommendation activity history', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('coalesces repeated detail views of the same opportunity', () => {
    const firstView = { opportunityId: '1', action: 'view' as const, at: 1000 };
    const result = appendRecommendationSignal([firstView], '1', 'view', 2000);

    expect(result).toEqual([{ ...firstView, at: 2000 }]);
  });

  it('stores history separately for each Moxie user and can clear it', () => {
    const values = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => values.get(key) || null,
        setItem: (key: string, value: string) => values.set(key, value),
        removeItem: (key: string) => values.delete(key)
      }
    });
    const history: RecommendationSignal[] = [{ opportunityId: '5', action: 'view', at: 1000 }];

    saveRecommendationHistory(10, history);

    expect(loadRecommendationHistory(10)).toEqual(history);
    expect(loadRecommendationHistory(11)).toEqual([]);
    clearRecommendationHistory(10);
    expect(loadRecommendationHistory(10)).toEqual([]);
  });
});

describe('volunteer match quiz', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('turns quiz answers into profile matching terms', () => {
    const answers: VolunteerQuizAnswers = {
      cause: 'education tutoring reading students school',
      contribution: 'teaching mentoring tutoring',
      availability: 'weekend',
      setting: 'in person local',
      impact: 'direct service people'
    };

    expect(volunteerQuizProfile(answers)).toMatchObject({
      preferred_categories: 'education tutoring reading students school',
      availability: 'weekend in person local'
    });
  });

  it('stores quiz answers separately for each user and can clear them', () => {
    const values = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => values.get(key) || null,
        setItem: (key: string, value: string) => values.set(key, value),
        removeItem: (key: string) => values.delete(key)
      }
    });
    const answers: VolunteerQuizAnswers = {
      cause: 'environment nature',
      contribution: 'hands-on',
      availability: 'weekend',
      setting: 'in person',
      impact: 'direct'
    };

    saveVolunteerQuiz(10, answers);

    expect(loadVolunteerQuiz(10)).toEqual(answers);
    expect(loadVolunteerQuiz(11)).toBeNull();
    clearVolunteerQuiz(10);
    expect(loadVolunteerQuiz(10)).toBeNull();
  });
});
