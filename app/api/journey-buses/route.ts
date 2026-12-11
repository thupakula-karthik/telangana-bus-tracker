import { GET as getLiveBuses } from "@/app/api/buses/route";
import { connection, NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import path from "node:path";

type Point = {
  latitude: number;
  longitude: number;
};

type ShapePoint = Point & {
  sequence: number;
};

type SegmentMatch = {
  distance: number;
  progress: number;
  bearing: number;
};

type Bus = {
  id: string;
  busNumber: string;
  latitude: number;
  longitude: number;
  bearing: number;
  speed: number;
  timestamp: number;
  gpsFreshness: string;
  tripId?: string | null;
  tripMatched?: boolean;
  routeNumber?: string | null;
  routeName?: string | null;
  origin?: string | null;
  destination?: string | null;
  depot?: string | null;
  serviceType?: string | null;
  category?: string | null;
};

type Shape = {
  shapeId: string;
  points: ShapePoint[];
  cumulative: number[];
  length: number;
};

type RouteCandidate = {
  shape: Shape;
  pickupProgress: number;
  destinationProgress: number;
  endpointScore: number;
};

let shapeDataPromise: Promise<Map<string, Shape>> | null = null;

const EARTH_RADIUS = 6371000;

// Maximum distance between selected coordinates and the GTFS road.
const ENDPOINT_TOLERANCE = 600;

// Maximum distance between a live bus and the selected GTFS road.
const BUS_TOLERANCE = 400;

// Direction is checked only when the bus is actually moving.
const MOVING_SPEED_THRESHOLD = 3;
const DIRECTION_TOLERANCE = 60;

// Allow closely matching GTFS shape alternatives for the same journey.
const ALTERNATIVE_SHAPE_SCORE = 200;

function radians(value: number) {
  return (value * Math.PI) / 180;
}

function distance(a: Point, b: Point) {
  const lat1 = radians(a.latitude);
  const lat2 = radians(b.latitude);
  const dLat = radians(b.latitude - a.latitude);
  const dLon = radians(b.longitude - a.longitude);

  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) *
      Math.cos(lat2) *
      Math.sin(dLon / 2) ** 2;

  return 2 * EARTH_RADIUS * Math.asin(Math.sqrt(h));
}

function bearingBetween(a: Point, b: Point) {
  const lat1 = radians(a.latitude);
  const lat2 = radians(b.latitude);
  const dLon = radians(b.longitude - a.longitude);

  const y = Math.sin(dLon) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) *
      Math.cos(lat2) *
      Math.cos(dLon);

  return (
    (Math.atan2(y, x) * 180) / Math.PI + 360
  ) % 360;
}

function angleDifference(a: number, b: number) {
  return Math.abs(((a - b + 540) % 360) - 180);
}

function projectToSegment(
  point: Point,
  start: Point,
  end: Point,
  startProgress: number,
  segmentLength: number
): SegmentMatch {
  const referenceLatitude = radians(point.latitude);
  const metersPerLat = 111320;
  const metersPerLon =
    111320 * Math.cos(referenceLatitude);

  const ax =
    (start.longitude - point.longitude) * metersPerLon;
  const ay =
    (start.latitude - point.latitude) * metersPerLat;
  const bx =
    (end.longitude - point.longitude) * metersPerLon;
  const by =
    (end.latitude - point.latitude) * metersPerLat;

  const dx = bx - ax;
  const dy = by - ay;
  const denominator = dx * dx + dy * dy;

  const t =
    denominator === 0
      ? 0
      : Math.max(
          0,
          Math.min(
            1,
            -(ax * dx + ay * dy) / denominator
          )
        );

  const closestX = ax + t * dx;
  const closestY = ay + t * dy;

  return {
    distance: Math.hypot(closestX, closestY),
    progress: startProgress + segmentLength * t,
    bearing: bearingBetween(start, end),
  };
}

function nearestOnShape(
  shape: Shape,
  point: Point
): SegmentMatch | null {
  let best: SegmentMatch | null = null;

  for (let i = 0; i < shape.points.length - 1; i++) {
    const match = projectToSegment(
      point,
      shape.points[i],
      shape.points[i + 1],
      shape.cumulative[i],
      shape.cumulative[i + 1] -
        shape.cumulative[i]
    );

    if (!best || match.distance < best.distance) {
      best = match;
    }
  }

  return best;
}

function parseCsvLine(line: string) {
  return line.split(",");
}

async function loadShapes(): Promise<Map<string, Shape>> {
  if (shapeDataPromise) return shapeDataPromise;

  shapeDataPromise = (async () => {
    const folder = path.join(
      process.cwd(),
      "data",
      "gtfs"
    );

    const shapesText = await readFile(
      path.join(folder, "shapes.txt"),
      "utf8"
    );

    const lines = shapesText.split(/\r?\n/);
    const header = parseCsvLine(lines[0] ?? "");

    const idIndex = header.indexOf("shape_id");
    const latIndex = header.indexOf("shape_pt_lat");
    const lonIndex = header.indexOf("shape_pt_lon");
    const sequenceIndex = header.indexOf(
      "shape_pt_sequence"
    );

    if (
      [idIndex, latIndex, lonIndex, sequenceIndex].some(
        (index) => index < 0
      )
    ) {
      throw new Error(
        "GTFS shapes.txt is missing required columns."
      );
    }

    const rawShapes = new Map<string, ShapePoint[]>();

    for (let i = 1; i < lines.length; i++) {
      if (!lines[i]?.trim()) continue;

      const columns = parseCsvLine(lines[i]);
      const shapeId = columns[idIndex];

      if (!shapeId) continue;

      const latitude = Number(columns[latIndex]);
      const longitude = Number(columns[lonIndex]);
      const sequence = Number(columns[sequenceIndex]);

      if (
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude) ||
        !Number.isFinite(sequence) ||
        Math.abs(latitude) > 90 ||
        Math.abs(longitude) > 180
      ) {
        continue;
      }

      const points = rawShapes.get(shapeId) ?? [];

      points.push({
        latitude,
        longitude,
        sequence,
      });

      rawShapes.set(shapeId, points);
    }

    const result = new Map<string, Shape>();

    for (const [shapeId, points] of rawShapes) {
      points.sort((a, b) => a.sequence - b.sequence);

      if (points.length < 2) continue;

      const cumulative = [0];

      for (let i = 1; i < points.length; i++) {
        cumulative.push(
          cumulative[i - 1] +
            distance(points[i - 1], points[i])
        );
      }

      result.set(shapeId, {
        shapeId,
        points,
        cumulative,
        length: cumulative[cumulative.length - 1],
      });
    }

    return result;
  })();

  try {
    return await shapeDataPromise;
  } catch (error) {
    shapeDataPromise = null;
    throw error;
  }
}

function parseCoordinate(
  value: string | null
): Point | null {
  if (!value) return null;

  const [latText, lonText] = value.split(",");

  const latitude = Number(latText);
  const longitude = Number(lonText);

  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    Math.abs(latitude) > 90 ||
    Math.abs(longitude) > 180
  ) {
    return null;
  }

  return { latitude, longitude };
}

function findRouteCandidates(
  shapes: Map<string, Shape>,
  pickup: Point,
  destination: Point
): RouteCandidate[] {
  const candidates: RouteCandidate[] = [];

  for (const shape of shapes.values()) {
    if (shape.points.length < 2) continue;

    const pickupMatch = nearestOnShape(shape, pickup);
    const destinationMatch = nearestOnShape(
      shape,
      destination
    );

    if (!pickupMatch || !destinationMatch) continue;

    // Both selected locations must be close to this actual GTFS road.
    if (
      pickupMatch.distance > ENDPOINT_TOLERANCE ||
      destinationMatch.distance > ENDPOINT_TOLERANCE
    ) {
      continue;
    }

    // The shape must travel from pickup towards destination.
    if (
      destinationMatch.progress <=
      pickupMatch.progress + 100
    ) {
      continue;
    }

    candidates.push({
      shape,
      pickupProgress: pickupMatch.progress,
      destinationProgress: destinationMatch.progress,
      endpointScore:
        pickupMatch.distance +
        destinationMatch.distance,
    });
  }

  if (candidates.length === 0) return [];

  candidates.sort(
    (a, b) => a.endpointScore - b.endpointScore
  );

  // Keep the best-fitting shape and close alternatives.
  const bestScore = candidates[0].endpointScore;

  return candidates.filter(
    (candidate) =>
      candidate.endpointScore <=
      bestScore + ALTERNATIVE_SHAPE_SCORE
  );
}

export async function GET(request: Request) {
  await connection();

  try {
    const url = new URL(request.url);

    const pickup = parseCoordinate(
      url.searchParams.get("from")
    );

    const destination = parseCoordinate(
      url.searchParams.get("to")
    );

    if (!pickup || !destination) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Valid pickup and destination coordinates are required.",
        },
        { status: 400 }
      );
    }

    const liveResponse = await getLiveBuses();
    const liveData = await liveResponse.json();

    if (
      !liveResponse.ok ||
      !Array.isArray(liveData.buses)
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "Unable to retrieve live bus positions.",
        },
        { status: 502 }
      );
    }

    const shapes = await loadShapes();

    // Find actual GTFS roads between the selected locations first.
    const routeCandidates = findRouteCandidates(
      shapes,
      pickup,
      destination
    );

    const allBuses: Bus[] = liveData.buses;

    // Do not require tripMatched or tripId here.
    const liveBuses = allBuses.filter(
      (bus) =>
        bus.gpsFreshness === "Live" &&
        Number.isFinite(bus.latitude) &&
        Number.isFinite(bus.longitude) &&
        Math.abs(bus.latitude) <= 90 &&
        Math.abs(bus.longitude) <= 180
    );

    const matches: Array<{
      bus: Bus;
      shapeId: string;
      coordinates: Point[];
      pickupProgress: number;
      destinationProgress: number;
      busProgress: number;
      routeDistanceMeters: number;
    }> = [];

    const seenBuses = new Set<string>();

    for (const bus of liveBuses) {
      const busPoint: Point = {
        latitude: bus.latitude,
        longitude: bus.longitude,
      };

      let bestMatch:
        | {
            candidate: RouteCandidate;
            busMatch: SegmentMatch;
          }
        | null = null;

      // Test this live bus against the actual road candidates.
      for (const candidate of routeCandidates) {
        const busMatch = nearestOnShape(
          candidate.shape,
          busPoint
        );

        if (!busMatch) continue;

        if (busMatch.distance > BUS_TOLERANCE) {
          continue;
        }

        // Bus must be between pickup and destination.
        if (
          busMatch.progress <
            candidate.pickupProgress - 100 ||
          busMatch.progress >
            candidate.destinationProgress + 100
        ) {
          continue;
        }

        // A stationary bus may have an unreliable bearing.
        // Only validate direction when it is actually moving.
        if (
          Number.isFinite(bus.speed) &&
          bus.speed > MOVING_SPEED_THRESHOLD &&
          Number.isFinite(bus.bearing) &&
          angleDifference(
            bus.bearing,
            busMatch.bearing
          ) > DIRECTION_TOLERANCE
        ) {
          continue;
        }

        if (
          !bestMatch ||
          busMatch.distance <
            bestMatch.busMatch.distance
        ) {
          bestMatch = {
            candidate,
            busMatch,
          };
        }
      }

      if (!bestMatch) continue;

      const busKey = bus.id || bus.busNumber;

      if (!busKey || seenBuses.has(busKey)) {
        continue;
      }

      seenBuses.add(busKey);

      const { candidate, busMatch } = bestMatch;

      matches.push({
        bus,
        shapeId: candidate.shape.shapeId,
        coordinates: candidate.shape.points.map(
          ({ latitude, longitude }) => ({
            latitude,
            longitude,
          })
        ),
        pickupProgress: candidate.pickupProgress,
        destinationProgress:
          candidate.destinationProgress,
        busProgress: busMatch.progress,
        routeDistanceMeters: Math.round(
          busMatch.distance
        ),
      });
    }

    // Show buses in order from pickup towards destination.
    matches.sort(
      (a, b) => a.busProgress - b.busProgress
    );

    return NextResponse.json({
      success: true,
      pickup,
      destination,
      total: matches.length,
      buses: matches,
      diagnostics: {
        totalFeedBuses: allBuses.length,
        liveGpsBuses: liveBuses.length,
        availableGtfsShapes: shapes.size,
        matchingRouteShapes: routeCandidates.length,
      },
      fetchedAt: new Date().toISOString(),
    });
  } catch (error) {
    console.error(
      "Journey bus matching error:",
      error
    );

    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Journey bus matching failed.",
      },
      { status: 500 }
    );
  }
}
