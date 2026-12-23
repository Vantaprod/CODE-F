export type LonLat = [number, number];

export type CentreKind = 'exchange' | 'central-bank' | 'hub';

export type FinancialCentre = {
  id: string;
  name: string;
  country: string;
  countryId: string; // ISO 3166-1 numeric string used by world-atlas
  exchange: string;
  lon: number;
  lat: number;
  tier: 1 | 2;
  kind: CentreKind;
};

export const CENTRES: FinancialCentre[] = [
  // Americas
  { id: 'nyc', name: 'New York',      country: 'United States',   countryId: '840', exchange: 'NYSE / NASDAQ', lon: -74.006,  lat: 40.7128, tier: 1, kind: 'exchange' },
  { id: 'chi', name: 'Chicago',       country: 'United States',   countryId: '840', exchange: 'CME / CBOT',    lon: -87.6298, lat: 41.8781, tier: 2, kind: 'exchange' },
  { id: 'was', name: 'Washington DC', country: 'United States',   countryId: '840', exchange: 'Federal Reserve', lon: -77.0369, lat: 38.9072, tier: 1, kind: 'central-bank' },
  { id: 'tor', name: 'Toronto',       country: 'Canada',          countryId: '124', exchange: 'TSX',           lon: -79.3832, lat: 43.6532, tier: 2, kind: 'exchange' },
  { id: 'mex', name: 'Mexico City',   country: 'Mexico',          countryId: '484', exchange: 'BMV',           lon: -99.1332, lat: 19.4326, tier: 2, kind: 'exchange' },
  { id: 'sao', name: 'Sao Paulo',     country: 'Brazil',          countryId: '076', exchange: 'B3',            lon: -46.6333, lat: -23.5505, tier: 1, kind: 'exchange' },
  { id: 'bue', name: 'Buenos Aires',  country: 'Argentina',       countryId: '032', exchange: 'BYMA',          lon: -58.3816, lat: -34.6037, tier: 2, kind: 'exchange' },

  // Europe
  { id: 'lon', name: 'London',        country: 'United Kingdom',  countryId: '826', exchange: 'LSE',           lon: -0.1276,  lat: 51.5072, tier: 1, kind: 'exchange' },
  { id: 'par', name: 'Paris',         country: 'France',          countryId: '250', exchange: 'Euronext',      lon: 2.3522,   lat: 48.8566, tier: 2, kind: 'exchange' },
  { id: 'ams', name: 'Amsterdam',     country: 'Netherlands',     countryId: '528', exchange: 'Euronext',      lon: 4.9041,   lat: 52.3676, tier: 2, kind: 'exchange' },
  { id: 'fra', name: 'Frankfurt',     country: 'Germany',         countryId: '276', exchange: 'XETRA / ECB',   lon: 8.6821,   lat: 50.1109, tier: 1, kind: 'central-bank' },
  { id: 'zur', name: 'Zurich',        country: 'Switzerland',     countryId: '756', exchange: 'SIX / BIS',     lon: 8.5417,   lat: 47.3769, tier: 2, kind: 'central-bank' },
  { id: 'bru', name: 'Brussels',      country: 'Belgium',         countryId: '056', exchange: 'Euronext / EU', lon: 4.3517,   lat: 50.8503, tier: 2, kind: 'central-bank' },
  { id: 'mad', name: 'Madrid',        country: 'Spain',           countryId: '724', exchange: 'BME',           lon: -3.7038,  lat: 40.4168, tier: 2, kind: 'exchange' },
  { id: 'mil', name: 'Milan',         country: 'Italy',           countryId: '380', exchange: 'Borsa Italiana', lon: 9.1900,  lat: 45.4642, tier: 2, kind: 'exchange' },
  { id: 'sto', name: 'Stockholm',     country: 'Sweden',          countryId: '752', exchange: 'Nasdaq Nordic', lon: 18.0686,  lat: 59.3293, tier: 2, kind: 'exchange' },
  { id: 'mos', name: 'Moscow',        country: 'Russia',          countryId: '643', exchange: 'MOEX',          lon: 37.6173,  lat: 55.7558, tier: 2, kind: 'exchange' },
  { id: 'ist', name: 'Istanbul',      country: 'Turkey',          countryId: '792', exchange: 'Borsa Istanbul', lon: 28.9784, lat: 41.0082, tier: 2, kind: 'exchange' },

  // Middle East & Africa
  { id: 'dub', name: 'Dubai',         country: 'United Arab Emirates', countryId: '784', exchange: 'DFM / DIFC', lon: 55.2708, lat: 25.2048, tier: 1, kind: 'hub' },
  { id: 'ruh', name: 'Riyadh',        country: 'Saudi Arabia',    countryId: '682', exchange: 'Tadawul',       lon: 46.6753,  lat: 24.7136, tier: 2, kind: 'exchange' },
  { id: 'jhb', name: 'Johannesburg',  country: 'South Africa',    countryId: '710', exchange: 'JSE',           lon: 28.0473,  lat: -26.2041, tier: 2, kind: 'exchange' },
  { id: 'lag', name: 'Lagos',         country: 'Nigeria',         countryId: '566', exchange: 'NGX',           lon: 3.3792,   lat: 6.5244, tier: 2, kind: 'exchange' },
  { id: 'nai', name: 'Nairobi',       country: 'Kenya',           countryId: '404', exchange: 'NSE',           lon: 36.8219,  lat: -1.2921, tier: 2, kind: 'exchange' },

  // Asia-Pacific
  { id: 'mum', name: 'Mumbai',        country: 'India',           countryId: '356', exchange: 'NSE / BSE',     lon: 72.8777,  lat: 19.0760, tier: 1, kind: 'exchange' },
  { id: 'sha', name: 'Shanghai',      country: 'China',           countryId: '156', exchange: 'SSE',           lon: 121.4737, lat: 31.2304, tier: 1, kind: 'exchange' },
  { id: 'pek', name: 'Beijing',       country: 'China',           countryId: '156', exchange: 'PBOC',          lon: 116.4074, lat: 39.9042, tier: 1, kind: 'central-bank' },
  { id: 'hkg', name: 'Hong Kong',     country: 'Hong Kong',       countryId: '344', exchange: 'HKEX',          lon: 114.1694, lat: 22.3193, tier: 1, kind: 'exchange' },
  { id: 'tpe', name: 'Taipei',        country: 'Taiwan',          countryId: '158', exchange: 'TWSE',          lon: 121.5654, lat: 25.0330, tier: 2, kind: 'exchange' },
  { id: 'sel', name: 'Seoul',         country: 'South Korea',     countryId: '410', exchange: 'KRX',           lon: 126.9780, lat: 37.5665, tier: 1, kind: 'exchange' },
  { id: 'tok', name: 'Tokyo',         country: 'Japan',           countryId: '392', exchange: 'TSE / BOJ',     lon: 139.6917, lat: 35.6895, tier: 1, kind: 'central-bank' },
  { id: 'sgp', name: 'Singapore',     country: 'Singapore',       countryId: '702', exchange: 'SGX / MAS',     lon: 103.8198, lat: 1.3521,  tier: 1, kind: 'hub' },
  { id: 'jkt', name: 'Jakarta',       country: 'Indonesia',       countryId: '360', exchange: 'IDX',           lon: 106.8456, lat: -6.2088, tier: 2, kind: 'exchange' },
  { id: 'bkk', name: 'Bangkok',       country: 'Thailand',        countryId: '764', exchange: 'SET',           lon: 100.5018, lat: 13.7563, tier: 2, kind: 'exchange' },
  { id: 'syd', name: 'Sydney',        country: 'Australia',       countryId: '036', exchange: 'ASX / RBA',     lon: 151.2093, lat: -33.8688, tier: 1, kind: 'central-bank' },
  { id: 'mel', name: 'Melbourne',     country: 'Australia',       countryId: '036', exchange: 'ASX',           lon: 144.9631, lat: -37.8136, tier: 2, kind: 'exchange' },
  { id: 'wlg', name: 'Wellington',    country: 'New Zealand',     countryId: '554', exchange: 'NZX / RBNZ',    lon: 174.7762, lat: -41.2865, tier: 2, kind: 'central-bank' },
];

export const CENTRE_BY_ID: Record<string, FinancialCentre> = Object.fromEntries(
  CENTRES.map((c) => [c.id, c]),
);

export type FlowKind = 'capital' | 'fx' | 'commodity';

export type Flow = {
  from: string;
  to: string;
  strength: number;
  kind: FlowKind;
};

export const SIMULATED_FLOWS: Flow[] = [
  { from: 'nyc', to: 'lon', strength: 0.95, kind: 'capital' },
  { from: 'lon', to: 'fra', strength: 0.72, kind: 'capital' },
  { from: 'nyc', to: 'tok', strength: 0.86, kind: 'capital' },
  { from: 'hkg', to: 'sgp', strength: 0.74, kind: 'capital' },
  { from: 'sha', to: 'hkg', strength: 0.68, kind: 'capital' },
  { from: 'sgp', to: 'syd', strength: 0.58, kind: 'fx' },
  { from: 'syd', to: 'tok', strength: 0.52, kind: 'fx' },
  { from: 'lon', to: 'dub', strength: 0.55, kind: 'fx' },
  { from: 'dub', to: 'mum', strength: 0.48, kind: 'commodity' },
  { from: 'sao', to: 'nyc', strength: 0.52, kind: 'commodity' },
  { from: 'jhb', to: 'lon', strength: 0.42, kind: 'commodity' },
  { from: 'nyc', to: 'chi', strength: 0.62, kind: 'capital' },
  { from: 'sao', to: 'mad', strength: 0.36, kind: 'capital' },
  { from: 'mum', to: 'lon', strength: 0.46, kind: 'capital' },
  { from: 'pek', to: 'fra', strength: 0.5, kind: 'commodity' },
];

export const COUNTRY_NAME_TO_ID: Record<string, string> = {
  'United States': '840',
  'United States of America': '840',
  'Canada': '124',
  'Mexico': '484',
  'Brazil': '076',
  'Argentina': '032',
  'United Kingdom': '826',
  'France': '250',
  'Germany': '276',
  'Euro Area': '276',
  'Netherlands': '528',
  'Switzerland': '756',
  'Belgium': '056',
  'Spain': '724',
  'Italy': '380',
  'Sweden': '752',
  'Russia': '643',
  'Turkey': '792',
  'United Arab Emirates': '784',
  'Saudi Arabia': '682',
  'South Africa': '710',
  'Nigeria': '566',
  'Kenya': '404',
  'India': '356',
  'China': '156',
  'Hong Kong': '344',
  'Hong Kong SAR': '344',
  'Taiwan': '158',
  'South Korea': '410',
  'Japan': '392',
  'Singapore': '702',
  'Indonesia': '360',
  'Thailand': '764',
  'Australia': '036',
  'New Zealand': '554',
};

export const REGIONS: Array<{
  id: string;
  label: string;
  center: LonLat;
  zoom: number;
}> = [
  { id: 'global',  label: 'Global',       center: [0, 10],       zoom: 1 },
  { id: 'amer',    label: 'Americas',     center: [-82, 12],     zoom: 2.2 },
  { id: 'europe',  label: 'Europe/UK',    center: [8, 50],       zoom: 3.6 },
  { id: 'mena',    label: 'MENA',         center: [42, 26],      zoom: 3.4 },
  { id: 'apac',    label: 'Asia-Pacific', center: [118, 12],     zoom: 2.4 },
  { id: 'africa',  label: 'Africa',       center: [20, -5],      zoom: 2.5 },
];

export const MAP_W = 1200;
export const MAP_H = 620;