
import { NextResponse } from "next/server";

import {
  getBusCategory,
  getCategoryCounts,
  getGpsFreshness,
  type LiveBus,
  type UpcomingStop,
} from "@/lib/bus-data";

import {
  getGtfsTripDetails,
  getNearestGtfsStop,
  type GtfsStop,
  type GtfsTripDetails,
} from "@/lib/gtfs-data";

const FEEDS = {
  vehicles:
    "https://maps.reclaim.city/tgsrtc/rt/vehicle_positions.json",

  updates:
    "https://maps.reclaim.city/tgsrtc/rt/trip_updates.json",

  status:
    "https://maps.reclaim.city/tgsrtc/rt/status.json",

  info:
    "https://maps.reclaim.city/tgsrtc/rt/vehicles_info.json",
};

// Last successful response in this server process.
let cachedPayload: any = null;
let cachedAt = 0;

// Concurrent API requests share the same refresh.
let inFlight: Promise<any> | null = null;

// Fresh-response cache duration.
const RESPONSE_CACHE_MS = 15 * 1000;

// Maximum age for stale fallback data.
const STALE_FALLBACK_MS = 3 * 60 * 1000;

/**
 * Fetch JSON with a specific timeout.
 */
async function fetchJson(
  url: string,
  timeoutMs: number
): Promise<any> {
  const response = await fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      Accept: "application/json",
    },
  });

  if (!response.ok) {
    throw new Error(
      `Feed returned HTTP ${response.status}: ${url}`
    );
  }

  return response.json();
}

/**
 * Safely convert unknown values to numbers.
 */
function toNumber(value: unknown): number | null {
  if (
    value === null ||
    value === undefined ||
    value === ""
  ) {
    return null;
  }

  const number = Number(value);

  return Number.isFinite(number) ? number : null;
}

/**
 * Convert Unix timestamp to ISO date.
 */
function getArrivalTime(value: unknown): string | null {
  const timestamp = toNumber(value);

  if (timestamp === null || timestamp <= 0) {
    return null;
  }

  return new Date(timestamp * 1000).toISOString();
}

/**
 * Build the complete live bus payload.
 */
async function buildPayload() {
  // Vehicle positions are essential.
  // Other feeds are optional.
  const results = await Promise.allSettled([
    fetchJson(FEEDS.vehicles, 12000),
    fetchJson(FEEDS.updates, 8000),
    fetchJson(FEEDS.status, 8000),
    fetchJson(FEEDS.info, 8000),
  ]);

  const vehicleResult = results[0];

  if (vehicleResult.status === "rejected") {
    throw vehicleResult.reason;
  }

  const vehicleData = vehicleResult.value;

  const updateData =
    results[1].status === "fulfilled"
      ? results[1].value
      : null;

  const statusData =
    results[2].status === "fulfilled"
      ? results[2].value
      : null;

  const infoData =
    results[3].status === "fulfilled"
      ? results[3].value
      : null;

  const feedWarnings: string[] = [];

  if (results[1].status === "rejected") {
    feedWarnings.push(
      "Trip updates feed is temporarily unavailable."
    );
  }

  if (results[2].status === "rejected") {
    feedWarnings.push(
      "Feed status is temporarily unavailable."
    );
  }

  if (results[3].status === "rejected") {
    feedWarnings.push(
      "Vehicle information feed is temporarily unavailable."
    );
  }

  const vehicleEntities: any[] =
    Array.isArray(vehicleData?.entity)
      ? vehicleData.entity
      : [];

  const updateEntities: any[] =
    Array.isArray(updateData?.entity)
      ? updateData.entity
      : [];

  const vehicleInfo = infoData?.v || {};

  // Map realtime trip updates by trip ID.
  const updatesByTrip = new Map<string, any>();

  for (const entity of updateEntities) {
    const update = entity?.tripUpdate;
    const tripId = update?.trip?.tripId;

    if (tripId) {
      updatesByTrip.set(String(tripId), update);
    }
  }

  // Extract active trip IDs.
  const tripIds = [
    ...new Set(
      vehicleEntities
        .map(
          (entity) =>
            entity?.vehicle?.trip?.tripId
        )
        .filter(
          (id): id is string => Boolean(id)
        )
        .map(String)
    ),
  ];

  let gtfsTrips = new Map<string, GtfsTripDetails>();

  try {
    gtfsTrips = await getGtfsTripDetails(tripIds);
  } catch (error) {
    console.error(
      "GTFS trip lookup unavailable:",
      error
    );

    feedWarnings.push(
      "GTFS route details are temporarily unavailable."
    );
  }

  const buses: LiveBus[] = [];

  let nearestStopMatches = 0;
  let coordinateOnlyLocations = 0;

  for (const entity of vehicleEntities) {
    const vehicle = entity?.vehicle;

    if (!vehicle) continue;

    const position = vehicle.position;
    const vehicleDetails = vehicle.vehicle || {};
    const trip = vehicle.trip || {};

    const latitude = toNumber(position?.latitude);
    const longitude = toNumber(position?.longitude);
    const timestamp = toNumber(vehicle.timestamp);

    const busNumber = String(
      vehicleDetails.label ||
        vehicleDetails.licensePlate ||
        vehicleDetails.id ||
        entity.id ||
        ""
    )
      .trim()
      .toUpperCase();

    if (
      !busNumber ||
      latitude === null ||
      longitude === null ||
      timestamp === null ||
      timestamp <= 0 ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180
    ) {
      continue;
    }

    const busId = String(
      vehicleDetails.id ||
        entity.id ||
        busNumber
    );

    const info = vehicleInfo[busId] || {};

    const serviceType = String(
      info.service ||
        info.serviceType ||
        "UNKNOWN"
    );

    const tripId = trip.tripId
      ? String(trip.tripId)
      : null;

    const tripDetails = tripId
      ? gtfsTrips.get(tripId)
      : undefined;

    const tripUpdate = tripId
      ? updatesByTrip.get(tripId)
      : undefined;

    // Find the closest known GTFS stop using live GPS.
    // This works even when the bus has no trip ID.
    let nearestStop = null;

    try {
      nearestStop = await getNearestGtfsStop(
        latitude,
        longitude
      );
    } catch (error) {
      console.error(
        `Nearest-stop lookup failed for ${busNumber}:`,
        error
      );
    }

    const locationSource =
      nearestStop
        ? "NEAREST_STOP"
        : "GPS_COORDINATES";

    const locationLabel =
      nearestStop
        ? `Near ${nearestStop.stopName}`
        : "GPS coordinates available";

    if (nearestStop) {
      nearestStopMatches++;
    } else {
      coordinateOnlyLocations++;
    }

    // Realtime stop updates.
    const realtimeStopUpdates: any[] =
      Array.isArray(tripUpdate?.stopTimeUpdate)
        ? [...tripUpdate.stopTimeUpdate]
        : [];

    realtimeStopUpdates.sort(
      (a, b) =>
        Number(a.stopSequence || 0) -
        Number(b.stopSequence || 0)
    );

    const scheduledStops: GtfsStop[] =
      tripDetails?.stops || [];

    const stopsById = new Map<string, GtfsStop>();
    const stopsBySequence = new Map<number, GtfsStop>();

    for (const stop of scheduledStops) {
      stopsById.set(stop.stopId, stop);
      stopsBySequence.set(stop.sequence, stop);
    }

    const nextStops: UpcomingStop[] = [];

    for (const realtimeStop of realtimeStopUpdates) {
      const stopId = String(
        realtimeStop.stopId || ""
      );

      const sequence = toNumber(
        realtimeStop.stopSequence
      );

      const scheduledStop =
        stopsById.get(stopId) ||
        (
          sequence !== null
            ? stopsBySequence.get(sequence)
            : undefined
        );

      if (!scheduledStop) continue;

      const arrivalTimestamp = toNumber(
        realtimeStop.arrival?.time
      );

      const arrivalTime =
        arrivalTimestamp !== null
          ? getArrivalTime(arrivalTimestamp)
          : null;

      const delaySeconds = toNumber(
        realtimeStop.arrival?.delay
      );

      nextStops.push({
        stopId: scheduledStop.stopId,
        stopName: scheduledStop.stopName,

        stopSequence:
          sequence !== null
            ? sequence
            : scheduledStop.sequence,

        arrivalTime,
        delaySeconds,
      });

      if (nextStops.length >= 5) {
        break;
      }
    }

    const freshness = getGpsFreshness(timestamp);

    const speedMetersPerSecond =
      toNumber(position?.speed) ?? 0;

    // Convert m/s to km/h.
    const speedKmh =
      Math.round(
        speedMetersPerSecond * 3.6 * 10
      ) / 10;

    const bearing =
      toNumber(position?.bearing) ?? 0;

    const electric =
      /^e[\s-]/i.test(serviceType) ||
      /^EV GARUDA SERVICE$/i.test(serviceType);

    const bus: LiveBus = {
      id: busId,
      busNumber,
      latitude,
      longitude,
      speed: speedKmh,
      bearing,
      timestamp,
      serviceType,
      category: getBusCategory(serviceType),

      depot: String(info.depot || "Unknown"),

      electric,

      lastUpdated: new Date(
        timestamp * 1000
      ).toISOString(),

      ...freshness,

      tripId,

      routeId:
        trip.routeId
          ? String(trip.routeId)
          : tripDetails?.routeId || null,

      routeNumber:
        tripDetails?.routeNumber || null,

      routeName:
        tripDetails?.routeName || null,

      origin:
        tripDetails?.origin || null,

      destination:
        tripDetails?.destination || null,

      nextStops,

      nextStop:
        nextStops[0]?.stopName || null,

      delaySeconds:
        nextStops[0]?.delaySeconds ?? null,

      tripMatched: Boolean(
        tripId && tripDetails
      ),

      // GPS-based location fallback.
      nearestStopId:
        nearestStop?.stopId || null,

      nearestStopName:
        nearestStop?.stopName || null,

      nearestStopLatitude:
        nearestStop?.latitude ?? null,

      nearestStopLongitude:
        nearestStop?.longitude ?? null,

      nearestStopDistanceMeters:
        nearestStop?.distanceMeters ?? null,

      locationLabel,
      locationSource,
    };

    buses.push(bus);
  }

  // Count GPS freshness.
  const freshnessCounts = {
    Live: 0,
    Delayed: 0,
    Stale: 0,
    Unknown: 0,
  };

  for (const bus of buses) {
    freshnessCounts[bus.gpsFreshness]++;
  }

  const matchedTrips = buses.filter(
    (bus) => bus.tripMatched
  ).length;

  return {
    success: true,

    network: "tgsrtc",

    total: buses.length,

    matchedTrips,

    unmatchedTrips:
      buses.length - matchedTrips,

    // Additional location statistics.
    nearestStopMatches,
    coordinateOnlyLocations,

    categories: getCategoryCounts(buses),

    freshness: freshnessCounts,

    buses,

    feedStatus: {
      ok: statusData?.ok ?? null,

      generatedAt:
        statusData?.generated_iso || null,

      vehicles:
        statusData?.vehicles ?? null,

      onTrip:
        statusData?.on_trip ?? null,

      tripUpdates:
        statusData?.trip_updates ?? null,

      inputAgeSeconds:
        statusData?.input_age_s ?? null,

      newestFixAgeSeconds:
        statusData?.newest_fix_age_s ?? null,
    },

    fetchedAt: new Date().toISOString(),

    sources: FEEDS,

    servedFromCache: false,

    feedWarning:
      feedWarnings.length > 0
        ? feedWarnings.join(" ")
        : null,
  };
}

/**
 * Return cached data or refresh the live feed.
 * Concurrent requests share one upstream refresh.
 */
async function getBusPayload() {
  // Recent successful response.
  if (
    cachedPayload &&
    Date.now() - cachedAt < RESPONSE_CACHE_MS
  ) {
    return {
      ...cachedPayload,
      servedFromCache: true,
    };
  }

  const joinedExistingRequest = Boolean(inFlight);

  if (!inFlight) {
    inFlight = buildPayload()
      .then((payload) => {
        cachedPayload = payload;
        cachedAt = Date.now();

        return payload;
      })
      .finally(() => {
        inFlight = null;
      });
  }

  const currentRequest = inFlight;

  try {
    const payload = await currentRequest;

    return joinedExistingRequest
      ? {
          ...payload,
          servedFromCache: true,
        }
      : payload;
  } catch (error) {
    // Return the last successful snapshot if upstream fails.
    if (
      cachedPayload &&
      Date.now() - cachedAt < STALE_FALLBACK_MS
    ) {
      console.warn(
        "Serving previous successful bus feed:",
        error
      );

      return {
        ...cachedPayload,

        servedFromCache: true,

        feedWarning:
          "The live feed is temporarily unavailable. Showing the last successful update.",
      };
    }

    throw error;
  }
}

/**
 * GET /api/buses
 */
export async function GET() {
  try {
    const payload = await getBusPayload();

    return NextResponse.json(payload, {
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    });
  } catch (error) {
    console.error(
      "TGSRTC live bus API error:",
      error
    );

    return NextResponse.json(
      {
        success: false,

        error:
          error instanceof Error
            ? error.message
            : "Unable to fetch live TGSRTC vehicle data.",
      },
      {
        status: 502,
        headers: {
          "Cache-Control": "no-store, max-age=0",
        },
      }
    );
  }
}
