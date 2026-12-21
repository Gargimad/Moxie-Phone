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

function dateOffset(days: number) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const parkCleanupDate = dateOffset(7);
const opportunities = [
  { title: 'Park cleanup', category: 'Environment', description: 'Clean local trails', city: 'Atlanta', state: 'GA', event_date: parkCleanupDate, is_remote: false, latitude: 33.749, longitude: -84.388 },
  { title: 'Online tutoring', category: 'Education', description: 'Help students', city: 'Remote', state: '', event_date: dateOffset(60), is_remote: true },
  { title: 'Today event', category: 'Community', description: 'Happening today', city: 'Atlanta', state: 'GA', event_date: dateOffset(0), is_remote: false },
  { title: 'Food bank', category: 'Community', description: 'Pack meals', city: 'Atlanta', state: 'GA', event_date: '', is_remote: 0, latitude: 34.0522, longitude: -118.2437 },
  { title: 'Past event', category: 'Community', description: 'Already happened', city: 'Atlanta', state: 'GA', event_date: dateOffset(-7), is_remote: false }
];

describe('opportunity filtering', () => {
  it('combines case-insensitive search, category, dates, attendance, and location filters', () => {
    const result = filterOpportunities(opportunities, {
      ...noFilters,
      search: 'TRAILS',
      category: 'environment',
      startDate: parkCleanupDate,
      endDate: parkCleanupDate,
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
      startDate: parkCleanupDate,
      endDate: parkCleanupDate
    });

    expect(result.map(item => item.title)).toEqual(['Park cleanup']);
  });

  it('excludes past opportunities while keeping upcoming and undated listings', () => {
    const result = filterOpportunities(opportunities, noFilters);

    expect(result.map(item => item.title)).toEqual(['Park cleanup', 'Online tutoring', 'Today event', 'Food bank']);
  });
});
