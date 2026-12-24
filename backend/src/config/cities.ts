export interface CityCoords {
  city: string;
  lat: number;
  lng: number;
  defaultAddress: string;
}

const CITY_MAP: Record<string, CityCoords> = {
  bengaluru: {
    city: "Bengaluru",
    lat: 12.9716,
    lng: 77.5946,
    defaultAddress: "MG Road, Bengaluru",
  },
  bangalore: {
    city: "Bengaluru",
    lat: 12.9716,
    lng: 77.5946,
    defaultAddress: "MG Road, Bengaluru",
  },
  mumbai: {
    city: "Mumbai",
    lat: 19.076,
    lng: 72.8777,
    defaultAddress: "Bandra West, Mumbai",
  },
  delhi: {
    city: "Delhi",
    lat: 28.6139,
    lng: 77.209,
    defaultAddress: "Connaught Place, Delhi",
  },
  hyderabad: {
    city: "Hyderabad",
    lat: 17.385,
    lng: 78.4867,
    defaultAddress: "Banjara Hills, Hyderabad",
  },
  chennai: {
    city: "Chennai",
    lat: 13.0827,
    lng: 80.2707,
    defaultAddress: "T. Nagar, Chennai",
  },
  pune: {
    city: "Pune",
    lat: 18.5204,
    lng: 73.8567,
    defaultAddress: "Shivajinagar, Pune",
  },
};

export function resolveCity(rawCity?: string): CityCoords {
  const key = (rawCity ?? "Bengaluru").trim().toLowerCase();
  return CITY_MAP[key] ?? CITY_MAP.bengaluru;
}

export function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function computeTravelMinutes(
  userLat: number,
  userLng: number,
  restLat: number,
  restLng: number
): number {
  const km = haversineKm(userLat, userLng, restLat, restLng);
  // ~24 km/h urban scooter speed + 2 min handover buffer, min 5 min
  return Math.max(5, Math.round(km * 2.5) + 2);
}

export function computeDeliveryEta(
  prepMinutes: number,
  userLat: number,
  userLng: number,
  restLat: number,
  restLng: number
): number {
  return prepMinutes + computeTravelMinutes(userLat, userLng, restLat, restLng);
}