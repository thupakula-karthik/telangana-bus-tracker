
import { NextResponse } from "next/server";
import { readFile } from "fs/promises";
import path from "path";

type ShapePoint = {
  lat: number;
  lon: number;
};

type TripInfo = {
  tripId: string;
  routeId: string;
  headsign: string;
};

type RouteInfo = {
  routeId: string;
  shortName: string;
  longName: string;
};

type Candidate = {
  shapeId: string;
  distanceMeters: number;
  directionDifference: number;
  score: number;
  trips: TripInfo[];
  routes: RouteInfo[];
};

const MAX_GPS_AGE_SECONDS = 5 * 60;
const VERY_STALE_AGE_SECONDS = 30 * 60;

let staticDataPromise:
  | Promise<{
      shapes: Map<string, ShapePoint[]>;
      tripsByShape: Map<string, TripInfo[]>;
      routes: Map<string, RouteInfo>;
    }>
  | undefined;

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let value = "";
  let quoted = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];

    if (char === '"') {
      if (quoted && line[i + 1] === '"') {
        value += '"';
        i++;
      } else {
        quoted = !quoted;
      }
    } else if (char === "," && !quoted) {
      result.push(value);
      value = "";
    } else {
      value += char;
    }
  }

  result.push(value);
  return result;
}

function getStaticData() {
  if (!staticDataPromise) {
    staticDataPromise = (async () => {
      const directory = path.join(process.cwd(), "data", "gtfs");

      const [shapesText, tripsText, routesText] = await Promise.all([
        readFile(path.join(directory, "shapes.txt"), "utf8"),
        readFile(path.join(directory, "trips.txt"), "utf8"),
        readFile(path.join(directory, "routes.txt"), "utf8"),
      ]);

      const shapes = new Map<string, ShapePoint[]>();
      const shapeLines = shapesText.split(/\r?\n/);
      const shapeHeader = parseCsvLine(shapeLines[0]);

      const shapeIdIndex = shapeHeader.indexOf("shape_id");
      const latIndex = shapeHeader.indexOf("shape_pt_lat");
      const lonIndex = shapeHeader.indexOf("shape_pt_lon");
      const sequenceIndex = shapeHeader.indexOf("shape_pt_sequence");

      if ([shapeIdIndex, latIndex, lonIndex].some((i) => i < 0)) {
        throw new Error("Invalid shapes.txt header.");
      }

      const shapeRows: {
        shapeId: string;
        lat: number;
        lon: number;
        sequence: number;
      }[] = [];

      for (let i = 1; i < shapeLines.length; i++) {
        const line = shapeLines[i];
        if (!line.trim()) continue;

        const row = parseCsvLine(line);
        const shapeId = row[shapeIdIndex];
        const lat = Number(row[latIndex]);
        const lon = Number(row[lonIndex]);
        const sequence =
          sequenceIndex >= 0 ? Number(row[sequenceIndex]) : i;

        if (
          !shapeId ||
          !Number.isFinite(lat) ||
          !Number.isFinite(lon) ||
          lat < -90 ||
          lat > 90 ||
          lon < -180 ||
          lon > 180
        ) {
          continue;
        }

        shapeRows.push({ shapeId, lat, lon, sequence });
      }

      shapeRows.sort(
        (a, b) =>
          a.shapeId.localeCompare(b.shapeId) ||
          a.sequence - b.sequence
      );

      for (const point of shapeRows) {
        const points = shapes.get(point.shapeId) ?? [];
        points.push({ lat: point.lat, lon: point.lon });
        shapes.set(point.shapeId, points);
      }

      const tripsByShape = new Map<string, TripInfo[]>();
      const tripLines = tripsText.split(/\r?\n/);
      const tripHeader = parseCsvLine(tripLines[0]);

      const tripIdIndex = tripHeader.indexOf("trip_id");
      const routeIdIndex = tripHeader.indexOf("route_id");
      const tripShapeIndex = tripHeader.indexOf("shape_id");
      const headsignIndex = tripHeader.indexOf("trip_headsign");

      if (
        tripIdIndex < 0 ||
        routeIdIndex < 0 ||
        tripShapeIndex < 0
      ) {
        throw new Error("Invalid trips.txt header.");
      }

      for (let i = 1; i < tripLines.length; i++) {
        const line = tripLines[i];
        if (!line.trim()) continue;

        const row = parseCsvLine(line);
        const shapeId = row[tripShapeIndex];

        if (!shapeId) continue;

        const trip: TripInfo = {
          tripId: row[tripIdIndex],
          routeId: row[routeIdIndex],
          headsign:
            headsignIndex >= 0 ? row[headsignIndex] : "",
        };

        const list = tripsByShape.get(shapeId) ?? [];

        if (
          list.length < 5 &&
          !list.some((item) => item.tripId === trip.tripId)
        ) {
          list.push(trip);
        }

        tripsByShape.set(shapeId, list);
      }

      const routes = new Map<string, RouteInfo>();
      const routeLines = routesText.split(/\r?\n/);
      const routeHeader = parseCsvLine(routeLines[0]);

      const routeTableIdIndex = routeHeader.indexOf("route_id");
      const shortIndex = routeHeader.indexOf("route_short_name");
      const longIndex = routeHeader.indexOf("route_long_name");

      if (routeTableIdIndex < 0) {
        throw new Error("Invalid routes.txt header.");
      }

      for (let i = 1; i < routeLines.length; i++) {
        const line = routeLines[i];
        if (!line.trim()) continue;

        const row = parseCsvLine(line);
        const routeId = row[routeTableIdIndex];

        if (!routeId) continue;

        routes.set(routeId, {
          routeId,
          shortName: shortIndex >= 0 ? row[shortIndex] : "",
          longName: longIndex >= 0 ? row[longIndex] : "",
        });
      }

      return { shapes, tripsByShape, routes };
    })();
  }

  return staticDataPromise;
}

function directionDifference(a: number, b: number) {
  return Math.abs(((a - b + 540) % 360) - 180);
}

function segmentBearing(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
) {
  const radians = Math.PI / 180;

  const y =
    Math.sin((lon2 - lon1) * radians) *
    Math.cos(lat2 * radians);

  const x =
    Math.cos(lat1 * radians) *
      Math.sin(lat2 * radians) -
    Math.sin(lat1 * radians) *
      Math.cos(lat2 * radians) *
      Math.cos((lon2 - lon1) * radians);

  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}

function distanceToSegment(
  busLat: number,
  busLon: number,
  a: ShapePoint,
  b: ShapePoint
) {
  const radians = Math.PI / 180;
  const metersPerDegree = 111320;
  const cosLat = Math.cos(busLat * radians);

  const ax = (a.lon - busLon) * metersPerDegree * cosLat;
  const ay = (a.lat - busLat) * metersPerDegree;
  const bx = (b.lon - busLon) * metersPerDegree * cosLat;
  const by = (b.lat - busLat) * metersPerDegree;

  const dx = bx - ax;
  const dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;

  let t = 0;

  if (lengthSquared > 0) {
    t = Math.max(
      0,
      Math.min(1, -(ax * dx + ay * dy) / lengthSquared)
    );
  }

  const closestX = ax + t * dx;
  const closestY = ay + t * dy;

  return Math.sqrt(
    closestX * closestX + closestY * closestY
  );
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ busNumber: string }> }
) {
  try {
    const { busNumber } = await params;

    const requestedNumber = decodeURIComponent(busNumber)
      .trim()
      .toUpperCase();

    if (!requestedNumber) {
      return NextResponse.json(
        { success: false, error: "Bus number is required." },
        { status: 400 }
      );
    }

    const liveResponse = await fetch(
      "https://maps.reclaim.city/tgsrtc/live/vehicles.json",
      { cache: "no-store" }
    );

    if (!liveResponse.ok) {
      throw new Error("Unable to retrieve live vehicle feed.");
    }

    const liveData = await liveResponse.json();

    const columns: string[] = liveData.cols ?? liveData.columns ?? [];

    const busIndex = columns.indexOf("veh");
    const latIndex = columns.indexOf("lat");
    const lonIndex = columns.indexOf("lon");
    const bearingIndex = columns.indexOf("brg");
    const speedIndex = columns.indexOf("spd");
    const timestampIndex = columns.indexOf("t");
    const typeIndex = columns.indexOf("type");

    if ([busIndex, latIndex, lonIndex].some((i) => i < 0)) {
      throw new Error("Unexpected live vehicle feed format.");
    }

    const vehicle = (liveData.buses ?? []).find(
      (row: unknown[]) =>
        String(row[busIndex] ?? "").trim().toUpperCase() ===
        requestedNumber
    );

    if (!vehicle) {
      return NextResponse.json(
        {
          success: false,
          busNumber: requestedNumber,
          error: "Bus not found in the live vehicle feed.",
          candidates: [],
        },
        { status: 404 }
      );
    }

    const latitude = Number(vehicle[latIndex]);
    const longitude = Number(vehicle[lonIndex]);
    const bearing = Number(vehicle[bearingIndex]);
    const speed = Number(vehicle[speedIndex]);

    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180
    ) {
      throw new Error("The bus GPS coordinates are invalid.");
    }

    const rawTimestamp =
      timestampIndex >= 0 ? Number(vehicle[timestampIndex]) : NaN;

    const nowSeconds = Date.now() / 1000;

    const validTimestamp =
      Number.isFinite(rawTimestamp) &&
      rawTimestamp > 0 &&
      rawTimestamp <= nowSeconds + 60;

    const gpsAgeSeconds = validTimestamp
      ? Math.max(0, Math.floor(nowSeconds - rawTimestamp))
      : null;

    const gpsStatus =
      gpsAgeSeconds === null
        ? "unknown"
        : gpsAgeSeconds > VERY_STALE_AGE_SECONDS
          ? "very-stale"
          : gpsAgeSeconds > MAX_GPS_AGE_SECONDS
            ? "stale"
            : "fresh";

    const vehicleInfo = {
      latitude,
      longitude,
      bearing: Number.isFinite(bearing) ? bearing : null,
      speed: Number.isFinite(speed) ? speed : null,
      category: typeIndex >= 0 ? vehicle[typeIndex] : null,
      timestamp: validTimestamp ? rawTimestamp : null,
      gpsAgeSeconds,
      gpsAgeMinutes:
        gpsAgeSeconds === null
          ? null
          : Math.round((gpsAgeSeconds / 60) * 10) / 10,
      gpsStatus,
      lastUpdated: validTimestamp
        ? new Date(rawTimestamp * 1000).toISOString()
        : null,
    };

    // Never match a scheduled route using stale or unknown GPS.
    if (gpsStatus !== "fresh") {
      return NextResponse.json({
        success: true,
        busNumber: requestedNumber,
        vehicle: vehicleInfo,
        matching: {
          method: "GPS proximity and direction comparison",
          skipped: true,
          confirmedTrip: false,
          explanation:
            gpsStatus === "unknown"
              ? "GPS timestamp is missing or invalid. Route matching was skipped."
              : "GPS position is stale. Route matching was skipped to avoid misleading results.",
        },
        candidates: [],
        source: "Live vehicle feed and static TGSRTC GTFS",
        fetchedAt: new Date().toISOString(),
      });
    }

    const { shapes, tripsByShape, routes } = await getStaticData();

    const candidates: Candidate[] = [];

    for (const [shapeId, points] of shapes) {
      if (points.length < 2) continue;

      let nearestDistance = Infinity;
      let nearestDirectionDifference = 180;

      for (let i = 0; i < points.length - 1; i++) {
        const a = points[i];
        const b = points[i + 1];

        const distance = distanceToSegment(
          latitude,
          longitude,
          a,
          b
        );

        if (distance < nearestDistance) {
          nearestDistance = distance;

          const shapeBearing = segmentBearing(
            a.lat,
            a.lon,
            b.lat,
            b.lon
          );

          nearestDirectionDifference = Number.isFinite(bearing)
            ? directionDifference(bearing, shapeBearing)
            : 180;
        }
      }

      if (nearestDistance > 2500) continue;

      const trips = tripsByShape.get(shapeId) ?? [];
      if (trips.length === 0) continue;

      const routeMap = new Map<string, RouteInfo>();

      for (const trip of trips) {
        const route = routes.get(trip.routeId);
        if (route) routeMap.set(route.routeId, route);
      }

      candidates.push({
        shapeId,
        distanceMeters: Math.round(nearestDistance),
        directionDifference: Math.round(
          nearestDirectionDifference
        ),
        score: Math.round(
          nearestDistance + nearestDirectionDifference * 12
        ),
        trips,
        routes: Array.from(routeMap.values()),
      });
    }

    candidates.sort((a, b) => a.score - b.score);

    return NextResponse.json({
      success: true,
      busNumber: requestedNumber,
      vehicle: vehicleInfo,
      matching: {
        method: "GPS proximity and direction comparison",
        maximumDistanceMeters: 2500,
        candidateCount: candidates.length,
        confirmedTrip: false,
        skipped: false,
        explanation:
          "These are nearby scheduled route candidates, not confirmed operating trips.",
      },
      candidates: candidates.slice(0, 10),
      source: "Live vehicle feed and static TGSRTC GTFS",
      fetchedAt: new Date().toISOString(),
    });
  } catch (error) {
    console.error("Route candidate API error:", error);

    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Unable to find route candidates.",
        candidates: [],
      },
      { status: 500 }
    );
  }
}
