
import { createReadStream } from "fs";
import { createInterface } from "readline";
import path from "path";

export interface GtfsStop {
  stopId: string;
  stopName: string;
  sequence: number;
  arrivalTime: string;
  departureTime: string;
}

export interface GtfsNearbyStop {
  stopId: string;
  stopName: string;
  latitude: number;
  longitude: number;
  distanceMeters: number;
}

export interface GtfsTripDetails {
  tripId: string;
  routeId: string;
  routeNumber: string;
  routeName: string;
  origin: string;
  destination: string;
  stops: GtfsStop[];
}

interface StaticStop {
  stopName: string;
  latitude: number | null;
  longitude: number | null;
}

interface StaticGtfs {
  stops: Map<string, StaticStop>;
  routes: Map<
    string,
    {
      routeNumber: string;
      routeName: string;
    }
  >;
  trips: Map<
    string,
    {
      routeId: string;
      headsign: string;
    }
  >;
  stopGrid: Map<string, StaticStopWithId[]>;
}

interface StaticStopWithId extends StaticStop {
  stopId: string;
}

const GTFS_DIR = path.join(process.cwd(), "data", "gtfs");

const GRID_SIZE = 0.05;
const MAX_NEAREST_STOP_DISTANCE_METERS = 10_000;

let staticGtfsPromise: Promise<StaticGtfs> | null = null;

const indexedStopTimes = new Map<string, GtfsStop[]>();
const indexedTripIds = new Set<string>();

let initialIndexPromise: Promise<void> | null = null;
let additionalIndexPromise: Promise<void> | null = null;
let lastAdditionalIndexTime = 0;

const ADDITIONAL_INDEX_INTERVAL_MS = 30 * 1000;

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let value = "";
  let insideQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];

    if (char === '"') {
      if (insideQuotes && line[i + 1] === '"') {
        value += '"';
        i++;
      } else {
        insideQuotes = !insideQuotes;
      }
    } else if (char === "," && !insideQuotes) {
      result.push(value);
      value = "";
    } else {
      value += char;
    }
  }

  result.push(value);
  return result;
}

async function readCsvMap(
  filename: string,
  keyColumn: string,
  valueColumns: string[]
): Promise<Map<string, Record<string, string>>> {
  const filePath = path.join(GTFS_DIR, filename);
  const result = new Map<string, Record<string, string>>();

  const reader = createInterface({
    input: createReadStream(filePath, {
      encoding: "utf8",
    }),
    crlfDelay: Infinity,
  });

  let firstLine = true;
  let keyIndex = -1;
  const columnIndexes: Record<string, number> = {};

  for await (const line of reader) {
    if (firstLine) {
      const headers = parseCsvLine(line).map((header) =>
        header.replace(/^\uFEFF/, "").trim()
      );

      keyIndex = headers.indexOf(keyColumn);

      if (keyIndex < 0) {
        throw new Error(
          `${keyColumn} column missing in ${filename}`
        );
      }

      for (const column of valueColumns) {
        columnIndexes[column] = headers.indexOf(column);
      }

      firstLine = false;
      continue;
    }

    if (!line.trim()) continue;

    const values = parseCsvLine(line);
    const key = values[keyIndex];

    if (!key) continue;

    const record: Record<string, string> = {};

    for (const column of valueColumns) {
      const index = columnIndexes[column];
      record[column] =
        index >= 0 ? values[index] || "" : "";
    }

    result.set(key, record);
  }

  return result;
}

function getGridKey(latitude: number, longitude: number): string {
  const latCell = Math.floor(latitude / GRID_SIZE);
  const lonCell = Math.floor(longitude / GRID_SIZE);

  return `${latCell}:${lonCell}`;
}

function calculateDistanceMeters(
  latitude1: number,
  longitude1: number,
  latitude2: number,
  longitude2: number
): number {
  const earthRadiusMeters = 6_371_000;
  const toRadians = (degrees: number) =>
    (degrees * Math.PI) / 180;

  const lat1 = toRadians(latitude1);
  const lat2 = toRadians(latitude2);
  const deltaLat = toRadians(latitude2 - latitude1);
  const deltaLon = toRadians(longitude2 - longitude1);

  const a =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(lat1) *
      Math.cos(lat2) *
      Math.sin(deltaLon / 2) ** 2;

  const safeA = Math.min(1, Math.max(0, a));

  return (
    earthRadiusMeters *
    2 *
    Math.atan2(
      Math.sqrt(safeA),
      Math.sqrt(1 - safeA)
    )
  );
}

async function loadStaticGtfs(): Promise<StaticGtfs> {
  const [stopRows, routeRows, tripRows] = await Promise.all([
    readCsvMap("stops.txt", "stop_id", [
      "stop_name",
      "stop_lat",
      "stop_lon",
    ]),

    readCsvMap("routes.txt", "route_id", [
      "route_short_name",
      "route_long_name",
    ]),

    readCsvMap("trips.txt", "trip_id", [
      "route_id",
      "trip_headsign",
    ]),
  ]);

  const stops = new Map<string, StaticStop>();
  const stopGrid = new Map<string, StaticStopWithId[]>();

  for (const [id, row] of stopRows) {
    const latitudeValue = Number(row.stop_lat);
    const longitudeValue = Number(row.stop_lon);

    const latitude =
      row.stop_lat && Number.isFinite(latitudeValue) &&
      latitudeValue >= -90 && latitudeValue <= 90
        ? latitudeValue
        : null;

    const longitude =
      row.stop_lon && Number.isFinite(longitudeValue) &&
      longitudeValue >= -180 && longitudeValue <= 180
        ? longitudeValue
        : null;

    const stop: StaticStop = {
      stopName: row.stop_name || id,
      latitude,
      longitude,
    };

    stops.set(id, stop);

    if (latitude === null || longitude === null) {
      continue;
    }

    const indexedStop: StaticStopWithId = {
      ...stop,
      stopId: id,
    };

    const key = getGridKey(latitude, longitude);
    const bucket = stopGrid.get(key) || [];

    bucket.push(indexedStop);
    stopGrid.set(key, bucket);
  }

  const routes = new Map<
    string,
    {
      routeNumber: string;
      routeName: string;
    }
  >();

  for (const [id, row] of routeRows) {
    routes.set(id, {
      routeNumber: row.route_short_name || "",
      routeName: row.route_long_name || "",
    });
  }

  const trips = new Map<
    string,
    {
      routeId: string;
      headsign: string;
    }
  >();

  for (const [id, row] of tripRows) {
    trips.set(id, {
      routeId: row.route_id || "",
      headsign: row.trip_headsign || "",
    });
  }

  console.log(
    `GTFS loaded: ${stops.size} stops, ` +
      `${routes.size} routes, ${trips.size} trips, ` +
      `${stopGrid.size} geographic stop groups.`
  );

  return {
    stops,
    routes,
    trips,
    stopGrid,
  };
}

function getStaticGtfs(): Promise<StaticGtfs> {
  if (!staticGtfsPromise) {
    staticGtfsPromise = loadStaticGtfs().catch((error) => {
      staticGtfsPromise = null;
      throw error;
    });
  }

  return staticGtfsPromise;
}

/**
 * Find the closest GTFS stop within 10 km of a GPS position.
 * Returns null when no stop is close enough.
 */
export async function getNearestGtfsStop(
  latitude: number,
  longitude: number
): Promise<GtfsNearbyStop | null> {
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return null;
  }

  const gtfs = await getStaticGtfs();

  const latCell = Math.floor(latitude / GRID_SIZE);
  const lonCell = Math.floor(longitude / GRID_SIZE);

  let nearest: GtfsNearbyStop | null = null;

  // Search a 5-by-5 grid around the bus.
  // Exact distances are calculated with Haversine.
  for (let latOffset = -2; latOffset <= 2; latOffset++) {
    for (let lonOffset = -2; lonOffset <= 2; lonOffset++) {
      const key =
        `${latCell + latOffset}:${lonCell + lonOffset}`;

      const bucket = gtfs.stopGrid.get(key);

      if (!bucket) continue;

      for (const stop of bucket) {
        if (
          stop.latitude === null ||
          stop.longitude === null
        ) {
          continue;
        }

        const distanceMeters = calculateDistanceMeters(
          latitude,
          longitude,
          stop.latitude,
          stop.longitude
        );

        if (
          distanceMeters <= MAX_NEAREST_STOP_DISTANCE_METERS &&
          (!nearest || distanceMeters < nearest.distanceMeters)
        ) {
          nearest = {
            stopId: stop.stopId,
            stopName: stop.stopName,
            latitude: stop.latitude,
            longitude: stop.longitude,
            distanceMeters: Math.round(distanceMeters),
          };
        }
      }
    }
  }

  return nearest;
}

/**
 * Scan stop_times.txt for requested trip IDs.
 * Existing indexed trips are not scanned again.
 */
async function scanStopTimes(tripIds: string[]): Promise<void> {
  const wanted = new Set(
    tripIds.filter(Boolean).filter(
      (tripId) => !indexedTripIds.has(tripId)
    )
  );

  if (wanted.size === 0) return;

  const filePath = path.join(GTFS_DIR, "stop_times.txt");

  const reader = createInterface({
    input: createReadStream(filePath, {
      encoding: "utf8",
    }),
    crlfDelay: Infinity,
  });

  let firstLine = true;

  let tripIndex = -1;
  let sequenceIndex = -1;
  let stopIndex = -1;
  let departureIndex = -1;
  let arrivalIndex = -1;

  const additions = new Map<string, GtfsStop[]>();

  for await (const line of reader) {
    if (firstLine) {
      const headers = parseCsvLine(line).map((header) =>
        header.replace(/^\uFEFF/, "").trim()
      );

      tripIndex = headers.indexOf("trip_id");
      sequenceIndex = headers.indexOf("stop_sequence");
      stopIndex = headers.indexOf("stop_id");
      departureIndex = headers.indexOf("departure_time");
      arrivalIndex = headers.indexOf("arrival_time");

      if (
        tripIndex < 0 ||
        sequenceIndex < 0 ||
        stopIndex < 0
      ) {
        throw new Error(
          "Required columns missing in stop_times.txt"
        );
      }

      firstLine = false;
      continue;
    }

    if (!line.trim()) continue;

    const values = parseCsvLine(line);
    const tripId = values[tripIndex];

    if (!tripId || !wanted.has(tripId)) {
      continue;
    }

    const sequence = Number(values[sequenceIndex]);
    const stopId = values[stopIndex];

    if (!stopId || !Number.isFinite(sequence)) {
      continue;
    }

    let stops = additions.get(tripId);

    if (!stops) {
      stops = [];
      additions.set(tripId, stops);
    }

    stops.push({
      stopId,
      stopName: "",
      sequence,
      arrivalTime:
        arrivalIndex >= 0 ? values[arrivalIndex] || "" : "",
      departureTime:
        departureIndex >= 0
          ? values[departureIndex] || ""
          : "",
    });
  }

  // Only commit after the complete file scan succeeds.
  for (const tripId of wanted) {
    const stops = additions.get(tripId) || [];

    stops.sort((a, b) => a.sequence - b.sequence);

    indexedStopTimes.set(tripId, stops);
    indexedTripIds.add(tripId);
  }

  console.log(
    `GTFS stop-times index: added ${wanted.size} trips; ` +
      `${indexedTripIds.size} trips indexed in total.`
  );
}

/**
 * Ensure requested trip IDs are indexed.
 * Additional scans are awaited when they are due.
 */
async function ensureStopTimes(tripIds: string[]): Promise<void> {
  const requestedIds = [
    ...new Set(tripIds.filter(Boolean)),
  ];

  if (requestedIds.length === 0) return;

  // First request: index all currently active trip IDs.
  if (indexedTripIds.size === 0) {
    if (!initialIndexPromise) {
      initialIndexPromise = scanStopTimes(requestedIds)
        .finally(() => {
          initialIndexPromise = null;
        });
    }

    await initialIndexPromise;
    return;
  }

  let missingIds = requestedIds.filter(
    (tripId) => !indexedTripIds.has(tripId)
  );

  if (missingIds.length === 0) return;

  // Wait for any scan already in progress.
  if (additionalIndexPromise) {
    await additionalIndexPromise;
  }

  missingIds = requestedIds.filter(
    (tripId) => !indexedTripIds.has(tripId)
  );

  if (missingIds.length === 0) return;

  // Avoid repeatedly scanning the 63 MB file.
  if (
    Date.now() - lastAdditionalIndexTime <
    ADDITIONAL_INDEX_INTERVAL_MS
  ) {
    return;
  }

  lastAdditionalIndexTime = Date.now();

  additionalIndexPromise = scanStopTimes(missingIds)
    .catch((error) => {
      console.error(
        "GTFS additional stop-times indexing failed:",
        error
      );

      throw error;
    })
    .finally(() => {
      additionalIndexPromise = null;
    });

  await additionalIndexPromise;
}

/**
 * Get complete static route and stop information.
 */
export async function getGtfsTripDetails(
  tripIds: string[]
): Promise<Map<string, GtfsTripDetails>> {
  const uniqueIds = [
    ...new Set(tripIds.filter(Boolean)),
  ];

  const output = new Map<string, GtfsTripDetails>();

  if (uniqueIds.length === 0) {
    return output;
  }

  const gtfs = await getStaticGtfs();

  await ensureStopTimes(uniqueIds);

  for (const tripId of uniqueIds) {
    const trip = gtfs.trips.get(tripId);

    const scheduledStops =
      indexedStopTimes.get(tripId) || [];

    if (!trip || scheduledStops.length === 0) {
      continue;
    }

    const route = gtfs.routes.get(trip.routeId);

    const stops: GtfsStop[] = scheduledStops.map((stop) => ({
      ...stop,
      stopName:
        gtfs.stops.get(stop.stopId)?.stopName || stop.stopId,
    }));

    const first = stops[0];
    const last = stops[stops.length - 1];

    output.set(tripId, {
      tripId,
      routeId: trip.routeId,
      routeNumber: route?.routeNumber || "",
      routeName: route?.routeName || "",
      origin: first.stopName,
      destination: last.stopName,
      stops,
    });
  }

  return output;
}
