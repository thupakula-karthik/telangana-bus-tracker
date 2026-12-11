
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import type { JourneyBus } from "./JourneyMapCanvas";

const JourneyMapCanvas = dynamic(
  () => import("./JourneyMapCanvas"),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-[430px] items-center justify-center rounded-2xl bg-slate-100">
        Loading live GPS map...
      </div>
    ),
  }
);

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

type JourneyBusApiResponse = {
  success: boolean;
  total: number;
  buses: JourneyBus[];
  fetchedAt?: string;
  error?: string;
};

type Point = {
  lat: number;
  lon: number;
};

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

function gpsAgeText(age: number | null | undefined) {
  if (age === null || age === undefined) {
    return "GPS time unavailable";
  }

  if (age < 1) {
    return "Updated less than a minute ago";
  }

  return `Updated ${age} minutes ago`;
}

export default function RoutesPage() {
  const [data, setData] = useState<JourneyData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [departureTime, setDepartureTime] = useState("");

  const [journeyBuses, setJourneyBuses] = useState<JourneyBus[]>([]);
  const [busLoading, setBusLoading] = useState(true);
  const [busError, setBusError] = useState("");
  const [busFetchedAt, setBusFetchedAt] = useState("");

  const loadJourneys = useCallback(
    async (
      origin: string,
      destination: string,
      searchTime: string
    ) => {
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

  // Load buses that match the actual selected GTFS journey route.
  const refreshLiveBuses = useCallback(async () => {
    try {
      const params = new URLSearchParams(window.location.search);

      const origin = params.get("from") || from;
      const destination = params.get("to") || to;

      if (!origin || !destination) {
        setJourneyBuses([]);
        setBusLoading(false);
        return;
      }

      const apiParams = new URLSearchParams({
        from: origin,
        to: destination,
      });

      const response = await fetch(
        `/api/journey-buses?${apiParams.toString()}`,
        {
          cache: "no-store",
        }
      );

      const result: JourneyBusApiResponse = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.error || "Unable to load matching journey buses."
        );
      }

      setJourneyBuses(
        Array.isArray(result.buses) ? result.buses : []
      );

      setBusFetchedAt(result.fetchedAt || "");
      setBusError("");
    } catch (err) {
      setBusError(
        err instanceof Error
          ? err.message
          : "Unable to refresh live journey buses."
      );
    } finally {
      setBusLoading(false);
    }
  }, [from, to]);

  // Initial timetable search.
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

  // Refresh matching GPS buses immediately and every 60 seconds.
  useEffect(() => {
    refreshLiveBuses();

    const interval = window.setInterval(() => {
      refreshLiveBuses();
    }, 60_000);

    return () => window.clearInterval(interval);
  }, [refreshLiveBuses]);

  // Selected journey coordinates.
  const corridor = useMemo(() => {
    const start = parsePoint(from);
    const end = parsePoint(to);

    if (!start || !end) {
      return null;
    }

    return { start, end };
  }, [from, to]);

  // These buses have already been matched by the journey API.
  const nearbyBuses = journeyBuses;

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

        {/* JOURNEY SEARCH */}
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
              onChange={(event) =>
                setDepartureTime(event.target.value)
              }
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

        
{/* PRIMARY FEATURE: LIVE RUNNING BUSES */}
<section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-lg">
  {/* Header */}
  <div className="bg-gradient-to-r from-green-50 via-white to-blue-50 p-5 sm:p-7">
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex items-center gap-3">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-green-600 text-2xl text-white shadow-md">
          🚌
        </div>

        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-extrabold text-slate-900 sm:text-2xl">
              Live Running Buses
            </h2>
            <span className="rounded-full bg-green-100 px-3 py-1 text-xs font-bold text-green-800">
              ● LIVE GPS
            </span>
          </div>

          <p className="mt-1 text-sm text-slate-600">
            Track buses travelling along your selected road.
          </p>
        </div>
      </div>

      <button
        onClick={refreshLiveBuses}
        disabled={busLoading}
        className="rounded-xl bg-green-600 px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {busLoading ? "↻ Refreshing..." : "↻ Refresh GPS"}
      </button>
    </div>

    {/* Statistics */}
    <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3">
      <div className="rounded-2xl border border-green-100 bg-white p-4 shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          Matching buses
        </p>
        <p className="mt-2 text-3xl font-extrabold text-green-700">
          {nearbyBuses.length}
        </p>
        <p className="mt-1 text-xs text-slate-500">
          On your selected route
        </p>
      </div>

      <div className="rounded-2xl border border-blue-100 bg-white p-4 shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          Fresh GPS
        </p>
        <p className="mt-2 text-3xl font-extrabold text-blue-700">
          {nearbyBuses.filter(
            (item) => item.bus.gpsFreshness === "Live"
          ).length}
        </p>
        <p className="mt-1 text-xs text-slate-500">
          Recently updated positions
        </p>
      </div>

      <div className="col-span-2 rounded-2xl border border-purple-100 bg-white p-4 shadow-sm sm:col-span-1">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          Route validation
        </p>
        <p className="mt-2 text-lg font-extrabold text-purple-700">
          GTFS Road
        </p>
        <p className="mt-1 text-xs text-slate-500">
          Actual road geometry
        </p>
      </div>
    </div>

    {busFetchedAt && (
      <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-slate-500">
        <span>🕒 Last refresh: {busFetchedAt}</span>
        <span>•</span>
        <span>Automatic refresh every 60 seconds</span>
      </div>
    )}
  </div>

  {/* Live GPS content */}
  <div className="p-5 sm:p-7">
    {busLoading && journeyBuses.length === 0 ? (
      <div className="rounded-2xl bg-slate-50 p-10 text-center">
        <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-green-100 border-t-green-600" />
        <p className="mt-4 font-bold text-slate-800">
          Finding live buses...
        </p>
        <p className="mt-1 text-sm text-slate-500">
          Checking live GPS positions against GTFS roads.
        </p>
      </div>
    ) : busError && journeyBuses.length === 0 ? (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-6">
        <p className="font-bold text-red-800">
          Live GPS data unavailable
        </p>
        <p className="mt-2 text-sm text-red-700">
          {busError}
        </p>
        <button
          onClick={refreshLiveBuses}
          className="mt-4 rounded-xl bg-red-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-red-800"
        >
          Try Again
        </button>
      </div>
    ) : !corridor ? (
      <div className="rounded-2xl bg-slate-50 p-7 text-center">
        <p className="text-lg font-bold text-slate-800">
          Journey locations required
        </p>
        <p className="mt-2 text-sm text-slate-600">
          Select a starting point and destination on the home page.
        </p>
      </div>
    ) : (
      <>
        {/* Map heading */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-extrabold text-slate-900">
              📍 Live Bus GPS Map
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              Follow buses along the selected GTFS road.
            </p>
          </div>

          <span className="rounded-full bg-green-50 px-3 py-1.5 text-xs font-bold text-green-800">
            {nearbyBuses.length} bus marker(s)
          </span>
        </div>

        {/* Map */}
        <div className="overflow-hidden rounded-2xl border border-slate-200 shadow-sm">
          <JourneyMapCanvas
            pickup={{
              latitude: corridor.start.lat,
              longitude: corridor.start.lon,
            }}
            destination={{
              latitude: corridor.end.lat,
              longitude: corridor.end.lon,
            }}
            buses={nearbyBuses}
          />
        </div>

        {/* Map legend */}
        <div className="mt-4 flex flex-wrap gap-4 text-xs font-medium text-slate-600">
          <span className="flex items-center gap-2">
            <span className="h-3 w-3 rounded-full bg-green-600" />
            Pickup
          </span>
          <span className="flex items-center gap-2">
            <span className="h-3 w-3 rounded-full bg-red-600" />
            Destination
          </span>
          <span className="flex items-center gap-2">
            <span className="h-3 w-3 rounded-full bg-amber-500" />
            Live bus
          </span>
          <span className="flex items-center gap-2">
            <span className="h-1 w-5 rounded bg-blue-600" />
            GTFS road
          </span>
        </div>

        {/* Bus cards heading */}
        <div className="mb-4 mt-8 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-lg font-extrabold text-slate-900">
              Available Live Buses
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              Bus details and latest GPS locations.
            </p>
          </div>
          <span className="text-sm font-bold text-green-700">
            {nearbyBuses.length} found
          </span>
        </div>

        {/* Empty state */}
        {nearbyBuses.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-5 py-10 text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-white text-3xl shadow-sm">
              🚌
            </div>

            <h3 className="mt-4 text-lg font-extrabold text-slate-800">
              No matching live buses found
            </h3>

            <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-slate-600">
              No live bus GPS positions currently match the selected
              GTFS road segment. This does not mean that no buses
              operate on this road.
            </p>

            <button
              onClick={refreshLiveBuses}
              className="mt-5 rounded-xl bg-green-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-green-700"
            >
              ↻ Refresh Live Buses
            </button>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {nearbyBuses.map((item) => {
              const bus = item.bus;

              const locationName = "Live GPS Location";

              return (
                <article
                  key={bus.id}
                  className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-green-300 hover:shadow-md"
                >
                  {/* Bus identity */}
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h4 className="text-xl font-extrabold text-slate-900">
                        {bus.busNumber}
                      </h4>
                      <p className="mt-1 text-sm font-medium text-slate-500">
                        {bus.serviceType || "Bus service"}
                      </p>
                    </div>

                    <span
                      className={`rounded-full px-3 py-1.5 text-xs font-bold ${gpsStatusClass(
                        bus.gpsFreshness as LiveBus["gpsFreshness"]
                      )}`}
                    >
                      ● {bus.gpsFreshness}
                    </span>
                  </div>

                  {/* Bus information */}
                  <div className="mt-5 grid grid-cols-2 gap-3">
                    <div className="rounded-xl bg-slate-50 p-3">
                      <p className="text-xs text-slate-500">
                        ⚡ Speed
                      </p>
                      <p className="mt-1 font-extrabold text-slate-900">
                        {Number(bus.speed).toFixed(1)} km/h
                      </p>
                    </div>

                    <div className="rounded-xl bg-slate-50 p-3">
                      <p className="text-xs text-slate-500">
                        🛣️ Distance from road
                      </p>
                      <p className="mt-1 font-extrabold text-slate-900">
                        {item.routeDistanceMeters} m
                      </p>
                    </div>

                    <div className="rounded-xl bg-slate-50 p-3">
                      <p className="text-xs text-slate-500">
                        🧭 GPS direction
                      </p>
                      <p className="mt-1 font-extrabold text-slate-900">
                        {Number(bus.bearing).toFixed(0)}°
                      </p>
                    </div>

                    <div className="rounded-xl bg-slate-50 p-3">
                      <p className="text-xs text-slate-500">
                        🚌 Category
                      </p>
                      <p className="mt-1 font-extrabold text-slate-900">
                        {bus.category || "Unknown"}
                      </p>
                    </div>
                  </div>

                  {/* GPS age and depot */}
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                    <span>
                      🕒 {gpsAgeText(bus.gpsAgeMinutes)}
                    </span>
                    <span>
                      {bus.depot || "Depot unavailable"}
                    </span>
                  </div>

                  {/* Location */}
                  <div className="mt-4 rounded-xl border border-green-100 bg-green-50 p-3">
                    <p className="text-xs font-semibold uppercase tracking-wide text-green-700">
                      Current nearby location
                    </p>
                    <p className="mt-1 flex items-center gap-2 text-sm font-bold text-green-900">
                      <span>📍</span>
                      {locationName}
                    </p>
                  </div>

                  {/* Google Maps */}
                  <a
                    href={`https://www.google.com/maps?q=${bus.latitude},${bus.longitude}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm font-bold text-blue-700 transition hover:bg-blue-100"
                  >
                    📍 View Bus on Google Maps
                    <span aria-hidden="true">↗</span>
                  </a>
                </article>
              );
            })}
          </div>
        )}
      </>
    )}

    {/* Refresh warning */}
    {busError && journeyBuses.length > 0 && (
      <p className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
        Latest refresh failed: {busError}. Displaying the previously
        retrieved GPS data.
      </p>
    )}
  </div>
</section>


        {/* SECONDARY FEATURE: TIMETABLE JOURNEY RESULTS */}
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

              <p className="mt-2 text-sm text-slate-600">
                {error}
              </p>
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
                      <p className="text-sm text-slate-500">
                        Departure
                      </p>

                      <p className="mt-1 text-2xl font-extrabold">
                        {option.leave}
                      </p>
                    </div>

                    <div>
                      <p className="text-sm text-slate-500">
                        Arrival
                      </p>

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
                        <p className="text-xs text-slate-500">
                          {label}
                        </p>

                        <p className="mt-1 font-bold">
                          {value} min
                        </p>
                      </div>
                    ))}
                  </div>

                  <h3 className="mt-6 font-bold">
                    Journey Details
                  </h3>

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
