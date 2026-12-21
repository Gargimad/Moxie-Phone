import { describe, expect, it } from 'vitest';
import { filterOpportunities, type OpportunityFilters } from './opportunity-filters';

const noFilters: OpportunityFilters = {
  search: '',
  category: '',
  startDate: '',
  endDate: '',
  attendance: 'any',
  location: '',
  origin: null,
  radiusMiles: null
};

const opportunities = [
  { title: 'Park cleanup', category: 'Environment', description: 'Clean local trails', city: 'Atlanta', state: 'GA', event_date: '2026-05-10', is_remote: false, latitude: 33.749, longitude: -84.388 },
  { title: 'Online tutoring', category: 'Education', description: 'Help students', city: 'Remote', state: '', event_date: '2026-06-15', is_remote: true },
  { title: 'Food bank', category: 'Community', description: 'Pack meals', city: 'Atlanta', state: 'GA', event_date: '', is_remote: 0, latitude: 34.0522, longitude: -118.2437 }
];

describe('opportunity filtering', () => {
  it('combines case-insensitive search, category, dates, attendance, and location filters', () => {
    const result = filterOpportunities(opportunities, {
      ...noFilters,
      search: 'TRAILS',
      category: 'environment',
      startDate: '2026-05-01',
      endDate: '2026-05-31',
      attendance: 'in-person',
      location: 'atlanta'
    });

    expect(result.map(item => item.title)).toEqual(['Park cleanup']);
  });

  it('excludes listings without coordinates from radius results', () => {
    const result = filterOpportunities(opportunities, {
      ...noFilters,
      origin: { latitude: 33.749, longitude: -84.388 },
      radiusMiles: 10
    });

    expect(result.map(item => item.title)).toEqual(['Park cleanup']);
  });

  it('excludes events with no date when a date range is selected', () => {
    const result = filterOpportunities(opportunities, {
      ...noFilters,
      startDate: '2026-05-01',
      endDate: '2026-05-31'
    });

    expect(result.map(item => item.title)).toEqual(['Park cleanup']);
  });
});
