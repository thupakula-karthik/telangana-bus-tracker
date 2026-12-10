
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

type JourneyLeg = {
  bus?: string;
  towards?: string;
  board?: string;
  board_at?: string;
  alight?: string;
  arrive_at?: string;
  stops?: number;
  walk_min?: number;
  walk_m?: number;
  role?: string;
};

type JourneyOption = {
  label: string;
  leave: string;
  arrive: string;
  total_min: number;
  walk_min: number;
  wait_min: number;
  ride_min: number;
  changes: number;
  legs: JourneyLeg[];
};

type JourneyData = {
  system: string;
  map?: string;
  from?: {
    name: string;
    warning?: string;
  };
  to?: {
    name: string;
  };
  options?: JourneyOption[];
  source?: string;
  error?: string;
};

type LiveBus = {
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
};

type BusApiResponse = {
  success: boolean;
  total: number;
  buses: LiveBus[];
  fetchedAt?: string;
  error?: string;
};

type Point = {
  lat: number;
  lon: number;
};

const CORRIDOR_RADIUS_KM = 5;

function currentTime() {
  const now = new Date();

  return `${String(now.getHours()).padStart(2, "0")}:${String(
    now.getMinutes()
  ).padStart(2, "0")}`;
}

function parsePoint(value: string): Point | null {
  const parts = value.split(",").map(Number);

  if (
    parts.length !== 2 ||
    !Number.isFinite(parts[0]) ||
    !Number.isFinite(parts[1]) ||
    Math.abs(parts[0]) > 90 ||
    Math.abs(parts[1]) > 180
  ) {
    return null;
  }

  return {
    lat: parts[0],
    lon: parts[1],
  };
}

function haversineDistance(a: Point, b: Point): number {
  const earthRadius = 6371;
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

  const latDifference = toRadians(b.lat - a.lat);
  const lonDifference = toRadians(b.lon - a.lon);

  const value =
    Math.sin(latDifference / 2) ** 2 +
    Math.cos(toRadians(a.lat)) *
      Math.cos(toRadians(b.lat)) *
      Math.sin(lonDifference / 2) ** 2;

  return (
    2 *
    earthRadius *
    Math.atan2(Math.sqrt(value), Math.sqrt(1 - value))
  );
}

// Approximate distance from a bus GPS point to the straight line
// between the selected origin and destination.
function distanceToCorridor(
  bus: Point,
  start: Point,
  end: Point
): number {
  const averageLatitude = ((start.lat + end.lat) / 2) * (Math.PI / 180);
  const kmPerDegreeLat = 111.32;
  const kmPerDegreeLon = 111.32 * Math.cos(averageLatitude);

  const x1 = 0;
  const y1 = 0;

  const x2 = (end.lon - start.lon) * kmPerDegreeLon;
  const y2 = (end.lat - start.lat) * kmPerDegreeLat;

  const px = (bus.lon - start.lon) * kmPerDegreeLon;
  const py = (bus.lat - start.lat) * kmPerDegreeLat;

  const dx = x2 - x1;
  const dy = y2 - y1;

  const lengthSquared = dx * dx + dy * dy;

  if (lengthSquared === 0) {
    return haversineDistance(bus, start);
  }

  const projection = Math.max(
    0,
    Math.min(1, (px * dx + py * dy) / lengthSquared)
  );

  const closestX = x1 + projection * dx;
  const closestY = y1 + projection * dy;

  return Math.sqrt(
    (px - closestX) ** 2 + (py - closestY) ** 2
  );
}

function gpsStatusClass(status: LiveBus["gpsFreshness"]) {
  switch (status) {
    case "Live":
      return "bg-green-100 text-green-800";
    case "Delayed":
      return "bg-amber-100 text-amber-800";
    case "Stale":
      return "bg-red-100 text-red-800";
    default:
      return "bg-slate-100 text-slate-700";
  }
}

function gpsAgeText(bus: LiveBus) {
  if (bus.gpsAgeMinutes === null) {
    return "GPS time unavailable";
  }

  if (bus.gpsAgeMinutes < 1) {
    return "Updated less than a minute ago";
  }

  return `Updated ${bus.gpsAgeMinutes} minutes ago`;
}

export default function RoutesPage() {
  const [data, setData] = useState<JourneyData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [departureTime, setDepartureTime] = useState("");

  const [buses, setBuses] = useState<LiveBus[]>([]);
  const [busLoading, setBusLoading] = useState(true);
  const [busError, setBusError] = useState("");
  const [busFetchedAt, setBusFetchedAt] = useState("");

  const loadJourneys = useCallback(
    async (origin: string, destination: string, searchTime: string) => {
      setLoading(true);
      setError("");
      setData(null);

      try {
        if (!origin || !destination) {
          throw new Error(
            "Starting point or destination is missing. Return home and select both bus stops."
          );
        }

        const apiParams = new URLSearchParams({
          from: origin,
          to: destination,
          time: searchTime,
        });

        const response = await fetch(
          `/api/plan?${apiParams.toString()}`
        );

        const result = await response.json();

        if (!response.ok) {
          throw new Error(
            result.error || "Unable to load journey information."
          );
        }

        setData(result);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Something went wrong while searching."
        );
      } finally {
        setLoading(false);
      }
    },
    []
  );

  const refreshLiveBuses = useCallback(async () => {
    try {
      const response = await fetch("/api/buses", {
        cache: "no-store",
      });

      const result: BusApiResponse = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error || "Unable to load live bus locations."
        );
      }

      setBuses(Array.isArray(result.buses) ? result.buses : []);
      setBusFetchedAt(result.fetchedAt || "");
      setBusError("");
    } catch (err) {
      setBusError(
        err instanceof Error
          ? err.message
          : "Unable to refresh live buses."
      );
    } finally {
      setBusLoading(false);
    }
  }, []);

  // Initial timetable search: calculate the current time only after mount.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const origin = params.get("from") || "";
    const destination = params.get("to") || "";
    const time = currentTime();

    setFrom(origin);
    setTo(destination);
    setDepartureTime(time);

    loadJourneys(origin, destination, time);
  }, [loadJourneys]);

  // Live buses refresh independently of the journey planner.
  useEffect(() => {
    refreshLiveBuses();

    const interval = window.setInterval(() => {
      refreshLiveBuses();
    }, 60_000);

    return () => window.clearInterval(interval);
  }, [refreshLiveBuses]);

  const corridor = useMemo(() => {
    const start = parsePoint(from);
    const end = parsePoint(to);

    if (!start || !end) {
      return null;
    }

    return { start, end };
  }, [from, to]);

  const nearbyBuses = useMemo(() => {
    if (!corridor) {
      return [];
    }

    return buses
      .map((bus) => ({
        ...bus,
        corridorDistance: distanceToCorridor(
          {
            lat: bus.latitude,
            lon: bus.longitude,
          },
          corridor.start,
          corridor.end
        ),
      }))
      .filter((bus) => bus.corridorDistance <= CORRIDOR_RADIUS_KM)
      .sort((a, b) => {
        const priority = {
          Live: 0,
          Delayed: 1,
          Unknown: 2,
          Stale: 3,
        };

        const statusDifference =
          priority[a.gpsFreshness] - priority[b.gpsFreshness];

        if (statusDifference !== 0) {
          return statusDifference;
        }

        return a.corridorDistance - b.corridorDistance;
      });
  }, [buses, corridor]);

  function handleSearchAgain() {
    if (!departureTime) {
      setError("Please select a departure time.");
      return;
    }

    loadJourneys(from, to, departureTime);
  }

  return (
    <main className="min-h-screen bg-slate-100 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-4">
          <a href="/" className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-lg font-bold text-white">
              BT
            </span>
            <span className="text-base font-extrabold sm:text-lg">
              Telangana Bus Tracker
            </span>
          </a>

          <a
            href="/"
            className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold transition hover:bg-slate-100"
          >
            Home
          </a>
        </div>
      </header>

      <div className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:py-10">
        <section>
          <p className="text-sm font-bold uppercase tracking-wider text-blue-600">
            Telangana public transport
          </p>

          <h1 className="mt-2 text-3xl font-extrabold sm:text-4xl">
            Track Buses & Plan Journeys
          </h1>

          <p className="mt-3 max-w-2xl text-slate-600">
            Find buses using live GPS locations and explore available
            TGSRTC timetable connections.
          </p>
        </section>

        {/* Journey search */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-100 font-bold text-blue-700">
              01
            </div>
            <div>
              <h2 className="text-xl font-bold">Journey Search</h2>
              <p className="text-sm text-slate-500">
                Search timetable-based bus connections.
              </p>
            </div>
          </div>

          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <div>
              <p className="mb-2 text-sm font-semibold text-slate-600">
                Starting point
              </p>
              <div className="break-all rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm font-medium">
                {data?.from?.name || from || "Not selected"}
              </div>
            </div>

            <div>
              <p className="mb-2 text-sm font-semibold text-slate-600">
                Destination
              </p>
              <div className="break-all rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm font-medium">
                {data?.to?.name || to || "Not selected"}
              </div>
            </div>
          </div>

          <div className="mt-5 max-w-xs">
            <label
              htmlFor="departureTime"
              className="mb-2 block text-sm font-semibold text-slate-600"
            >
              Departure time
            </label>

            <input
              id="departureTime"
              type="time"
              value={departureTime}
              onChange={(event) => setDepartureTime(event.target.value)}
              className="w-full rounded-xl border border-slate-300 px-4 py-3 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            />
          </div>

          <button
            onClick={handleSearchAgain}
            disabled={loading || !from || !to || !departureTime}
            className="mt-5 rounded-xl bg-blue-600 px-6 py-3 font-bold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading ? "Searching..." : "Search Journeys"}
          </button>

          {data?.from?.warning && (
            <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              <p className="font-bold">Verify starting location</p>
              <p className="mt-1">{data.from.warning}</p>
            </div>
          )}
        </section>

        {/* PRIMARY FEATURE: LIVE BUSES */}
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-100 p-5 sm:p-7">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-green-100 font-bold text-green-700">
                  GPS
                </div>

                <div>
                  <h2 className="text-xl font-extrabold sm:text-2xl">
                    Live Running Buses
                  </h2>
                  <p className="mt-1 text-sm text-slate-500">
                    Buses detected near your selected journey corridor.
                  </p>
                </div>
              </div>

              <button
                onClick={refreshLiveBuses}
                disabled={busLoading}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold transition hover:bg-slate-50 disabled:opacity-50"
              >
                {busLoading ? "Refreshing..." : "Refresh GPS"}
              </button>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div className="rounded-xl bg-slate-50 p-4">
                <p className="text-xs font-medium text-slate-500">
                  Nearby buses
                </p>
                <p className="mt-1 text-2xl font-extrabold">
                  {nearbyBuses.length}
                </p>
              </div>

              <div className="rounded-xl bg-slate-50 p-4">
                <p className="text-xs font-medium text-slate-500">
                  Fresh GPS
                </p>
                <p className="mt-1 text-2xl font-extrabold text-green-700">
                  {nearbyBuses.filter((bus) => bus.gpsFreshness === "Live").length}
                </p>
              </div>

              <div className="col-span-2 rounded-xl bg-slate-50 p-4 sm:col-span-1">
                <p className="text-xs font-medium text-slate-500">
                  Search corridor
                </p>
                <p className="mt-1 text-2xl font-extrabold">
                  {CORRIDOR_RADIUS_KM} km
                </p>
              </div>
            </div>

            {busFetchedAt && (
              <p className="mt-3 text-xs text-slate-500">
                Last feed refresh: {busFetchedAt}
                {" · "}Automatic refresh every 60 seconds
              </p>
            )}
          </div>

          <div className="p-5 sm:p-7">
            {busLoading && buses.length === 0 ? (
              <div className="rounded-xl bg-slate-50 p-8 text-center">
                <div className="mx-auto h-9 w-9 animate-spin rounded-full border-4 border-green-100 border-t-green-600" />
                <p className="mt-4 font-semibold">
                  Loading live GPS buses...
                </p>
                <p className="mt-1 text-sm text-slate-500">
                  Connecting to the TGSRTC live vehicle feed.
                </p>
              </div>
            ) : busError && buses.length === 0 ? (
              <div className="rounded-xl border border-red-200 bg-red-50 p-5">
                <p className="font-bold text-red-800">
                  Live GPS data unavailable
                </p>
                <p className="mt-1 text-sm text-red-700">{busError}</p>
                <button
                  onClick={refreshLiveBuses}
                  className="mt-4 rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white"
                >
                  Try Again
                </button>
              </div>
            ) : !corridor ? (
              <div className="rounded-xl bg-slate-50 p-6 text-center">
                <p className="font-bold">Journey locations required</p>
                <p className="mt-2 text-sm text-slate-600">
                  Select a starting point and destination on the home page
                  to find buses near that corridor.
                </p>
              </div>
            ) : nearbyBuses.length === 0 ? (
              <div className="rounded-xl bg-slate-50 p-7 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-white text-lg font-bold text-slate-500">
                  GPS
                </div>
                <h3 className="mt-4 text-lg font-bold">
                  No buses detected near this corridor
                </h3>
                <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-slate-600">
                  The live feed currently has no vehicles within{" "}
                  {CORRIDOR_RADIUS_KM} km of the straight-line corridor
                  between your selected locations. This does not mean that
                  no buses are operating elsewhere.
                </p>
                <button
                  onClick={refreshLiveBuses}
                  className="mt-5 rounded-xl bg-blue-600 px-5 py-3 text-sm font-bold text-white hover:bg-blue-700"
                >
                  Refresh Live Buses
                </button>
              </div>
            ) : (
              <>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-slate-700">
                    {nearbyBuses.length} bus(es) within the search corridor
                  </p>
                  <p className="text-xs text-slate-500">
                    Sorted by GPS freshness and distance
                  </p>
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  {nearbyBuses.map((bus) => (
                    <article
                      key={bus.id}
                      className="rounded-xl border border-slate-200 p-4 transition hover:border-blue-300 hover:shadow-sm"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <p className="text-lg font-extrabold text-slate-900">
                            {bus.busNumber}
                          </p>
                          <p className="mt-1 text-sm text-slate-600">
                            {bus.serviceType}
                          </p>
                        </div>

                        <span
                          className={`rounded-full px-3 py-1 text-xs font-bold ${gpsStatusClass(
                            bus.gpsFreshness
                          )}`}
                        >
                          {bus.gpsFreshness}
                        </span>
                      </div>

                      <div className="mt-4 grid grid-cols-2 gap-3">
                        <div className="rounded-lg bg-slate-50 p-3">
                          <p className="text-xs text-slate-500">
                            Speed
                          </p>
                          <p className="mt-1 font-bold">
                            {bus.speed.toFixed(1)} km/h
                          </p>
                        </div>

                        <div className="rounded-lg bg-slate-50 p-3">
                          <p className="text-xs text-slate-500">
                            Corridor distance
                          </p>
                          <p className="mt-1 font-bold">
                            {bus.corridorDistance.toFixed(2)} km
                          </p>
                        </div>

                        <div className="rounded-lg bg-slate-50 p-3">
                          <p className="text-xs text-slate-500">
                            GPS direction
                          </p>
                          <p className="mt-1 font-bold">
                            {bus.bearing.toFixed(0)}°
                          </p>
                        </div>

                        <div className="rounded-lg bg-slate-50 p-3">
                          <p className="text-xs text-slate-500">
                            Category
                          </p>
                          <p className="mt-1 font-bold">
                            {bus.category}
                          </p>
                        </div>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                        <span>{gpsAgeText(bus)}</span>
                        <span>{bus.depot}</span>
                      </div>

                      <a
                        href={`https://www.google.com/maps?q=${bus.latitude},${bus.longitude}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-4 inline-flex rounded-lg border border-blue-200 px-3 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50"
                      >
                        View GPS Location
                      </a>
                    </article>
                  ))}
                </div>
              </>
            )}

            {busError && buses.length > 0 && (
              <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
                Latest refresh failed: {busError}. Displaying the previously
                retrieved GPS data.
              </p>
            )}
          </div>
        </section>

        {/* SECONDARY FEATURE: JOURNEY RESULTS */}
        <section>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-bold uppercase tracking-wider text-blue-600">
                Timetable service
              </p>
              <h2 className="mt-1 text-2xl font-extrabold">
                Available Journeys
              </h2>
            </div>
          </div>

          {loading && (
            <div className="mt-4 rounded-xl bg-white p-7 text-center shadow-sm">
              <div className="mx-auto h-8 w-8 animate-spin rounded-full border-4 border-blue-100 border-t-blue-600" />
              <p className="mt-3 font-semibold">
                Checking timetable connections...
              </p>
            </div>
          )}

          {!loading && error && (
            <div className="mt-4 rounded-xl border border-red-200 bg-white p-5">
              <p className="font-bold text-red-800">
                Journey search unavailable
              </p>
              <p className="mt-2 text-sm text-slate-600">{error}</p>
            </div>
          )}

          {!loading && data && !data.options?.length && (
            <div className="mt-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
              <h3 className="font-bold text-slate-900">
                No timetable journeys found
              </h3>
              <p className="mt-2 text-sm leading-6 text-slate-600">
                No matching connections were returned for this departure
                time. Try another time or check again later.
              </p>
              <p className="mt-3 text-sm font-semibold text-green-700">
                Live GPS buses are displayed separately above.
              </p>
            </div>
          )}

          {!loading && data?.options && data.options.length > 0 && (
            <div className="mt-4 space-y-5">
              {data.options.map((option, index) => (
                <article
                  key={`${option.leave}-${option.arrive}-${index}`}
                  className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="rounded-full bg-blue-100 px-3 py-1 text-sm font-bold text-blue-700">
                      {option.label}
                    </span>
                    <span className="text-sm text-slate-500">
                      {option.changes} transfer(s)
                    </span>
                  </div>

                  <div className="mt-5 grid grid-cols-2 gap-4">
                    <div>
                      <p className="text-sm text-slate-500">Departure</p>
                      <p className="mt-1 text-2xl font-extrabold">
                        {option.leave}
                      </p>
                    </div>
                    <div>
                      <p className="text-sm text-slate-500">Arrival</p>
                      <p className="mt-1 text-2xl font-extrabold">
                        {option.arrive}
                      </p>
                    </div>
                  </div>

                  <div className="mt-5 grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-4 sm:grid-cols-4">
                    {[
                      ["Total time", option.total_min],
                      ["Bus travel", option.ride_min],
                      ["Walking", option.walk_min],
                      ["Waiting", option.wait_min],
                    ].map(([label, value]) => (
                      <div key={String(label)}>
                        <p className="text-xs text-slate-500">{label}</p>
                        <p className="mt-1 font-bold">{value} min</p>
                      </div>
                    ))}
                  </div>

                  <h3 className="mt-6 font-bold">Journey Details</h3>

                  <div className="mt-3 space-y-3">
                    {option.legs.map((leg, legIndex) => (
                      <div
                        key={legIndex}
                        className="rounded-xl border border-slate-200 p-4"
                      >
                        {leg.bus ? (
                          <>
                            <p className="font-bold text-blue-700">
                              Bus {leg.bus}
                            </p>
                            {leg.towards && (
                              <p className="mt-1 text-sm text-slate-600">
                                Towards: {leg.towards}
                              </p>
                            )}

                            <div className="mt-3 grid grid-cols-2 gap-3">
                              <div>
                                <p className="text-xs text-slate-500">
                                  Board at
                                </p>
                                <p className="font-semibold">
                                  {leg.board || "--"}
                                </p>
                                <p className="text-sm text-slate-600">
                                  {leg.board_at || "--"}
                                </p>
                              </div>

                              <div>
                                <p className="text-xs text-slate-500">
                                  Get down at
                                </p>
                                <p className="font-semibold">
                                  {leg.alight || "--"}
                                </p>
                                <p className="text-sm text-slate-600">
                                  {leg.arrive_at || "--"}
                                </p>
                              </div>
                            </div>

                            {leg.stops !== undefined && (
                              <p className="mt-3 text-xs text-slate-500">
                                {leg.stops} stops
                              </p>
                            )}
                          </>
                        ) : (
                          <p className="text-sm text-slate-600">
                            Walk approximately {leg.walk_m ?? 0} metres
                            ({leg.walk_min ?? 0} minutes)
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </article>
              ))}
            </div>
          )}

          {data?.map && (
            <a
              href={data.map}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-5 inline-flex font-semibold text-blue-600 hover:underline"
            >
              Open journey map
            </a>
          )}

          {data?.source && (
            <p className="mt-4 text-xs text-slate-500">
              Timetable source: {data.source}
            </p>
          )}
        </section>
      </div>

      <footer className="border-t border-slate-200 bg-white px-4 py-6 text-center text-sm text-slate-500">
        Telangana Bus Tracker | Live GPS tracking and journey planning
      </footer>
    </main>
  );
}
