
export interface UpcomingStop {
  stopId: string;
  stopName: string;
  stopSequence: number;
  arrivalTime: string | null;
  delaySeconds: number | null;
}

export interface LiveBus {
  id: string;
  busNumber: string;
  latitude: number;
  longitude: number;
  speed: number;
  bearing: number;
  timestamp: number;
  serviceType: string;
  category: string;
  depot: string;
  electric: boolean;
  lastUpdated: string;

  gpsStatus: "Recent" | "Stale";
  gpsFreshness: "Live" | "Delayed" | "Stale" | "Unknown";
  gpsAgeMinutes: number | null;

  tripId?: string | null;
  routeId?: string | null;
  routeNumber?: string | null;
  routeName?: string | null;
  origin?: string | null;
  destination?: string | null;
  nextStop?: string | null;
  nextStops?: UpcomingStop[];
  delaySeconds?: number | null;
  tripMatched?: boolean;

  // Nearest known GTFS stop to the live GPS position.
  nearestStopId?: string | null;
  nearestStopName?: string | null;
  nearestStopLatitude?: number | null;
  nearestStopLongitude?: number | null;
  nearestStopDistanceMeters?: number | null;

  // Passenger-friendly location information.
  locationLabel?: string | null;
  locationSource?: "NEAREST_STOP" | "GPS_COORDINATES";
}

const CATEGORY_RULES: Record<string, string> = {
  PALLEVELUGU: "Palle Velugu",

  "CITY ORDINARY": "City",
  "E CITY ORDINARY": "City",

  "METRO EXPRESS": "Metro",
  "E-METRO EXPRESS": "Metro",
  "METRO DELUXE": "Metro",
  "E-METRO AC": "Metro",

  EXPRESS: "Express / Deluxe",
  "E EXPRESS": "Express / Deluxe",
  DELUXE: "Express / Deluxe",
  "E DELUXE": "Express / Deluxe",
  "SEMI DELUXE": "Express / Deluxe",

  "SUPER LUXURY": "Premium",
  "E SUPER LUXURY": "Premium",
  RAJADHANI: "Premium",
  "E-GARUDA": "Premium",
  "EV GARUDA SERVICE": "Premium",
  PUSHPAK: "Premium",

  "LAHARI NON A/C SLEEPER CUM SEATER": "Sleeper",
  "LAHARI A/C SLEEPER CUM SEATER": "Sleeper",
  "LAHARI SLEEPER NON A/C": "Sleeper",
  "LAHARI SLEEPER A/C": "Sleeper",

  CARGO: "Other",
};

const LIVE_LIMIT_SECONDS = 5 * 60;
const DELAYED_LIMIT_SECONDS = 30 * 60;
const FUTURE_TIMESTAMP_TOLERANCE_SECONDS = 60;

export function getBusCategory(serviceType: string): string {
  return CATEGORY_RULES[serviceType.trim().toUpperCase()] || "Other";
}

export function getGpsFreshness(timestamp: number): {
  gpsStatus: "Recent" | "Stale";
  gpsFreshness: LiveBus["gpsFreshness"];
  gpsAgeMinutes: number | null;
} {
  const now = Math.floor(Date.now() / 1000);
  const ageSeconds = now - timestamp;

  if (ageSeconds < -FUTURE_TIMESTAMP_TOLERANCE_SECONDS) {
    return {
      gpsStatus: "Stale",
      gpsFreshness: "Unknown",
      gpsAgeMinutes: null,
    };
  }

  const safeAgeSeconds = Math.max(0, ageSeconds);
  const gpsAgeMinutes =
    Math.round((safeAgeSeconds / 60) * 10) / 10;

  let gpsFreshness: LiveBus["gpsFreshness"];

  if (safeAgeSeconds <= LIVE_LIMIT_SECONDS) {
    gpsFreshness = "Live";
  } else if (safeAgeSeconds <= DELAYED_LIMIT_SECONDS) {
    gpsFreshness = "Delayed";
  } else {
    gpsFreshness = "Stale";
  }

  return {
    gpsStatus: gpsFreshness === "Live" ? "Recent" : "Stale",
    gpsFreshness,
    gpsAgeMinutes,
  };
}

export function getCategoryCounts(buses: LiveBus[]) {
  const counts: Record<string, number> = {
    "Palle Velugu": 0,
    City: 0,
    Metro: 0,
    "Express / Deluxe": 0,
    Premium: 0,
    Sleeper: 0,
    Other: 0,
  };

  for (const bus of buses) {
    counts[bus.category] = (counts[bus.category] || 0) + 1;
  }

  return counts;
}

/**
 * Backward-compatible normalizer for the older vehicles.json format.
 */
export function normalizeBuses(data: any): LiveBus[] {
  const columns: string[] = Array.isArray(data?.cols)
    ? data.cols
    : Array.isArray(data?.columns)
      ? data.columns
      : [];

  const rows: any[] = Array.isArray(data?.buses)
    ? data.buses
    : [];

  const get = (row: any[], name: string) => {
    const index = columns.indexOf(name);
    return index >= 0 ? row[index] : undefined;
  };

  return rows
    .map((row): LiveBus | null => {
      const latitude = Number(get(row, "lat"));
      const longitude = Number(get(row, "lon"));
      const timestamp = Number(get(row, "t"));

      const serviceType = String(get(row, "type") || "UNKNOWN");
      const busNumber = String(get(row, "veh") || "")
        .trim()
        .toUpperCase();

      if (
        !busNumber ||
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude) ||
        !Number.isFinite(timestamp) ||
        timestamp <= 0 ||
        latitude < -90 ||
        latitude > 90 ||
        longitude < -180 ||
        longitude > 180
      ) {
        return null;
      }

      const electric =
        /^e[\s-]/i.test(serviceType) ||
        /^EV GARUDA SERVICE$/i.test(serviceType);

      return {
        id: String(get(row, "id") ?? busNumber),
        busNumber,
        latitude,
        longitude,
        speed: Number(get(row, "spd")) || 0,
        bearing: Number(get(row, "brg")) || 0,
        timestamp,
        serviceType,
        category: getBusCategory(serviceType),
        depot: String(get(row, "depot") || "Unknown"),
        electric,
        lastUpdated: new Date(timestamp * 1000).toISOString(),
        ...getGpsFreshness(timestamp),
      };
    })
    .filter((bus): bus is LiveBus => bus !== null);
}
