export type OpportunityGeoPoint = { latitude: number; longitude: number };
export type OpportunityAttendanceFilter = 'any' | 'remote' | 'in-person';

export type OpportunityFilters = {
  search: string;
  category: string;
  startDate: string;
  endDate: string;
  attendance: OpportunityAttendanceFilter;
  location: string;
  origin: OpportunityGeoPoint | null;
  radiusMiles: number | null;
};

type Opportunity = Record<string, unknown>;

function text(value: unknown) {
  return value == null ? '' : String(value);
}

function dateKey(value: unknown) {
  const raw = text(value).trim();
  if (!raw) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString().slice(0, 10);
}

function localDateKey(date: Date) {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function remoteValue(value: unknown): boolean | null {
  if (value === true || value === 1) return true;
  if (value === false || value === 0) return false;
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  if (['true', '1', 'yes', 'remote'].includes(normalized)) return true;
  if (['false', '0', 'no', 'in-person', 'in person'].includes(normalized)) return false;
  return null;
}

function coordinate(value: unknown, min: number, max: number) {
  if (value == null || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= min && parsed <= max ? parsed : null;
}

function opportunityPoint(item: Opportunity): OpportunityGeoPoint | null {
  const latitude = coordinate(item.latitude, -90, 90);
  const longitude = coordinate(item.longitude, -180, 180);
  return latitude == null || longitude == null ? null : { latitude, longitude };
}

function distanceMiles(from: OpportunityGeoPoint, to: OpportunityGeoPoint) {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const latitudeDelta = radians(to.latitude - from.latitude);
  const longitudeDelta = radians(to.longitude - from.longitude);
  const haversine = Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(radians(from.latitude)) * Math.cos(radians(to.latitude)) *
    Math.sin(longitudeDelta / 2) ** 2;
  return 3958.8 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

export function filterOpportunities<T extends Opportunity>(items: T[], filters: OpportunityFilters): T[] {
  const search = filters.search.trim().toLowerCase();
  const category = filters.category.trim().toLowerCase();
  const location = filters.location.trim().toLowerCase();
  const startDate = filters.startDate;
  const endDate = filters.endDate;
  const today = localDateKey(new Date());

  return items.filter(item => {
    const categoryValue = text(item.category).trim().toLowerCase();
    const searchable = [item.title, item.description, item.category, item.city, item.state, item.location]
      .map(value => text(value).toLowerCase())
      .join(' ');
    if (search && !searchable.includes(search)) return false;
    if (category && categoryValue !== category) return false;

    const eventDate = dateKey(item.event_date);
    if (eventDate && eventDate < today) return false;
    if ((startDate || endDate) && !eventDate) return false;
    if (startDate && eventDate < startDate) return false;
    if (endDate && eventDate > endDate) return false;

    const isRemote = remoteValue(item.is_remote);
    if (filters.attendance === 'remote' && isRemote !== true) return false;
    if (filters.attendance === 'in-person' && isRemote !== false) return false;

    if (location) {
      const locationText = [item.city, item.state, item.location]
        .map(value => text(value).toLowerCase())
        .join(' ');
      if (!locationText.includes(location)) return false;
    }

    if (filters.origin && filters.radiusMiles != null) {
      const point = opportunityPoint(item);
      if (!point || distanceMiles(filters.origin, point) > filters.radiusMiles) return false;
    }
    return true;
  });
}
