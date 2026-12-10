
import { NextResponse } from "next/server";
import { readFile } from "fs/promises";
import path from "path";

type StopRecord = {
  stop_id: string;
  stop_name: string;
  stop_lat?: string;
  stop_lon?: string;
};

type StopTimeUpdate = {
  stopSequence?: number;
  stopId?: string;
  arrival?: {
    time?: string;
    delay?: number;
  };
  departure?: {
    time?: string;
    delay?: number;
  };
  scheduleRelationship?: string | number;
};

type TripUpdate = {
  trip?: {
    tripId?: string;
    routeId?: string;
    startDate?: string;
  };
  vehicle?: {
    id?: string;
    label?: string;
  };
  stopTimeUpdate?: StopTimeUpdate[];
  timestamp?: string;
};

type TripUpdateEntity = {
  tripUpdate?: TripUpdate;
};

function parseCsvLine(line: string): string[] {
  const values: string[] = [];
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
      values.push(value);
      value = "";
    } else {
      value += char;
    }
  }

  values.push(value);
  return values;
}

async function loadStops(): Promise<Map<string, StopRecord>> {
  const filePath = path.join(
    process.cwd(),
    "data",
    "gtfs",
    "stops.txt"
  );

  const content = await readFile(filePath, "utf8");
  const lines = content.replace(/^\uFEFF/, "").split(/\r?\n/);

  if (lines.length < 2) {
    throw new Error("The GTFS stops file is empty.");
  }

  const headers = parseCsvLine(lines[0]);
  const stopIdIndex = headers.indexOf("stop_id");
  const stopNameIndex = headers.indexOf("stop_name");
  const latIndex = headers.indexOf("stop_lat");
  const lonIndex = headers.indexOf("stop_lon");

  if (stopIdIndex === -1 || stopNameIndex === -1) {
    throw new Error(
      "Required stop_id or stop_name column is missing."
    );
  }

  const stops = new Map<string, StopRecord>();

  for (const line of lines.slice(1)) {
    if (!line.trim()) continue;

    const columns = parseCsvLine(line);
    const stopId = columns[stopIdIndex];

    if (!stopId) continue;

    stops.set(stopId, {
      stop_id: stopId,
      stop_name: columns[stopNameIndex] || stopId,
      stop_lat: latIndex >= 0 ? columns[latIndex] : undefined,
      stop_lon: lonIndex >= 0 ? columns[lonIndex] : undefined,
    });
  }

  return stops;
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ busNumber: string }> }
) {
  try {
    const { busNumber } = await params;
    const requestedBus = decodeURIComponent(busNumber)
      .trim()
      .toUpperCase();

    if (!requestedBus) {
      return NextResponse.json(
        {
          success: false,
          error: "Bus number is required.",
        },
        { status: 400 }
      );
    }

    const [feedResponse, stops] = await Promise.all([
      fetch(
        "https://maps.reclaim.city/tgsrtc/rt/trip_updates.json",
        { cache: "no-store" }
      ),
      loadStops(),
    ]);

    if (!feedResponse.ok) {
      throw new Error(
        `TripUpdates feed returned HTTP ${feedResponse.status}.`
      );
    }

    const feed = await feedResponse.json();
    const entities: TripUpdateEntity[] = feed.entity || [];

    // Match using the bus registration number in vehicle.label.
    const matchingEntity = entities.find((entity) => {
      const label = entity.tripUpdate?.vehicle?.label;

      return label?.trim().toUpperCase() === requestedBus;
    });

    // A bus may have GPS data without a real-time TripUpdate.
    // Return HTTP 200 with an empty stop list in that situation.
    if (!matchingEntity?.tripUpdate) {
      return NextResponse.json({
        success: true,
        busNumber: requestedBus,
        hasTripUpdate: false,
        message:
          "No real-time trip or upcoming stop updates are currently available for this bus.",
        tripId: null,
        routeId: null,
        startDate: null,
        totalStops: 0,
        matchedStopNames: 0,
        stops: [],
        fetchedAt: new Date().toISOString(),
        source: "Reclaim.city TGSRTC GTFS Realtime + static GTFS",
      });
    }

    const trip = matchingEntity.tripUpdate;

    const upcomingStops = (trip.stopTimeUpdate || [])
      .map((update) => {
        const stopId = update.stopId || "";
        const stop = stops.get(stopId);

        const arrival = update.arrival || update.departure;
        const timeValue = arrival?.time;
        const unixTime = timeValue ? Number(timeValue) : null;

        return {
          stopSequence: update.stopSequence ?? null,
          stopId,
          stopName: stop?.stop_name || null,
          latitude: stop?.stop_lat
            ? Number(stop.stop_lat)
            : null,
          longitude: stop?.stop_lon
            ? Number(stop.stop_lon)
            : null,
          arrivalTime:
            unixTime !== null && Number.isFinite(unixTime)
              ? new Date(unixTime * 1000).toISOString()
              : null,
          arrivalTimeUnix: unixTime,
          delaySeconds: arrival?.delay ?? null,
          scheduleRelationship:
            update.scheduleRelationship ?? null,
        };
      })
      .sort(
        (a, b) =>
          (a.stopSequence ?? 0) - (b.stopSequence ?? 0)
      );

    return NextResponse.json({
  success: true,
  busNumber: requestedBus,
  hasTripUpdate: true,
  tripId: trip.trip?.tripId ?? null,
  routeId: trip.trip?.routeId ?? null,
  startDate: trip.trip?.startDate ?? null,
  totalStops: upcomingStops.length,
  matchedStopNames: upcomingStops.filter(
    (stop) => stop.stopName
  ).length,
  stops: upcomingStops,
  fetchedAt: new Date().toISOString(),
  source: "Reclaim.city TGSRTC GTFS Realtime + static GTFS",
});
  } catch (error) {
    console.error("Upcoming stops API error:", error);

    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Unable to load upcoming stops.",
      },
      { status: 500 }
    );
  }
}
